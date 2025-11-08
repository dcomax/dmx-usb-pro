/**
 * DMX USB Pro Bridge - C Program
 * 
 * Bridge between Node.js and USB DMX Pro device with internal timing/buffering
 * - Maintains DMX universe buffer internally
 * - Sends packets at fixed rate (40Hz default)
 * - Accepts channel updates from Node.js via stdin
 * - Ensures stable, consistent transmission timing
 * 
 * Compile: gcc -o dmx-bridge dmx-bridge.c
 * Usage: ./dmx-bridge <device_path> [refresh_rate_hz]
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <termios.h>
#include <errno.h>
#include <sys/select.h>
#include <sys/ioctl.h>
#include <time.h>
#include <signal.h>
#include <stdint.h>

#ifdef __APPLE__
#include <IOKit/serial/ioss.h>
#endif

#define DMX_UNIVERSE_SIZE 512
#define BUFFER_SIZE 4096
#define DEFAULT_REFRESH_RATE 40  // Hz

// DMX USB Pro protocol constants
#define START_OF_MSG 0x7E
#define END_OF_MSG 0xE7
#define SEND_DMX 0x06

int serial_fd = -1;
volatile int is_running = 1;
volatile int is_sending = 0; // Flag to prevent concurrent writes

unsigned char dmx_universe[DMX_UNIVERSE_SIZE + 1];       // Read buffer (current state being sent)
unsigned char dmx_universe_write[DMX_UNIVERSE_SIZE + 1]; // Write buffer (updated by stdin)

int refresh_rate = DEFAULT_REFRESH_RATE;
int test_mode = 0; // Test mode: blink channel 210
long test_last_toggle = 0;
int test_channel_value = 0;

/**
 * Signal handler for graceful shutdown
 */
void signal_handler(int sig) {
    (void)sig; // Suppress unused parameter warning
    is_running = 0;
}

/**
 * Get current time in milliseconds
 */
long get_time_ms() {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

/**
 * Open serial port for DMX data transmission
 */
int open_dmx_port(const char *device_path) {
    fprintf(stderr, "Attempting to open %s...\n", device_path);
    fflush(stderr);
    
    // Open in non-blocking mode first
    serial_fd = open(device_path, O_RDWR | O_NOCTTY | O_NONBLOCK);
    if (serial_fd < 0) {
        fprintf(stderr, "ERROR: Failed to open %s: %s (errno=%d)\n", device_path, strerror(errno), errno);
        fflush(stderr);
        return -1;
    }
    
    fprintf(stderr, "Port opened (non-blocking), fd=%d\n", serial_fd);
    fflush(stderr);
    
    // Configure serial port first (while non-blocking)
    // Then make it blocking for writes
    
    // Configure serial port: 250000 baud, 8N2
    struct termios tty;
    if (tcgetattr(serial_fd, &tty) != 0) {
        fprintf(stderr, "ERROR: Failed to get serial attributes: %s\n", strerror(errno));
        close(serial_fd);
        return -1;
    }
    
    // Set baud rate to 250000
    // On macOS, need to use ioctl with IOSSIOSPEED for custom baud rates
    speed_t baud = 250000;
    
#ifdef __APPLE__
    // macOS: Use ioctl to set custom baud rate
    if (ioctl(serial_fd, IOSSIOSPEED, &baud) == -1) {
        fprintf(stderr, "WARNING: Could not set 250000 baud via ioctl: %s\n", strerror(errno));
        // Fallback to standard rate
        cfsetospeed(&tty, B115200);
        cfsetispeed(&tty, B115200);
    } else {
        // Still need to set in termios for compatibility
        cfsetospeed(&tty, B115200); // Closest standard rate
        cfsetispeed(&tty, B115200);
    }
#else
    // Linux: Try cfsetspeed first
    if (cfsetspeed(&tty, baud) != 0) {
        // Fallback to standard rate
        cfsetospeed(&tty, B115200);
        cfsetispeed(&tty, B115200);
        fprintf(stderr, "WARNING: Could not set 250000 baud, using 115200\n");
    }
#endif
    
    tty.c_cflag &= ~PARENB;  // No parity
    tty.c_cflag &= ~CSTOPB;  // 1 stop bit (DMX uses 2, but we'll set it properly)
    tty.c_cflag &= ~CSIZE;
    tty.c_cflag |= CS8;      // 8 data bits
    tty.c_cflag &= ~CRTSCTS; // No hardware flow control
    tty.c_cflag |= CREAD | CLOCAL; // Enable receiver, ignore modem controls
    
    // Set 2 stop bits for DMX (CSTOPB = 1 means 2 stop bits)
    tty.c_cflag |= CSTOPB;
    
    tty.c_lflag &= ~ICANON;
    tty.c_lflag &= ~ECHO;
    tty.c_lflag &= ~ECHOE;
    tty.c_lflag &= ~ISIG;
    
    tty.c_iflag &= ~(IXON | IXOFF | IXANY);
    tty.c_iflag &= ~(IGNBRK | BRKINT | PARMRK | ISTRIP | INLCR | IGNCR | ICRNL);
    
    tty.c_oflag &= ~OPOST;
    tty.c_oflag &= ~ONLCR;
    
    tty.c_cc[VMIN] = 0;
    tty.c_cc[VTIME] = 0;
    
    if (tcsetattr(serial_fd, TCSANOW, &tty) != 0) {
        fprintf(stderr, "ERROR: Failed to set serial attributes: %s\n", strerror(errno));
        close(serial_fd);
        return -1;
    }
    
    // Now make it blocking for writes (reads stay non-blocking)
    int flags = fcntl(serial_fd, F_GETFL, 0);
    fcntl(serial_fd, F_SETFL, flags & ~O_NONBLOCK);
    
    fprintf(stderr, "Port configured and set to blocking mode\n");
    fflush(stderr);
    
    return 0;
}

/**
 * Send DMX packet
 * Packet format: [0x7E, 0x06, len_lsb, len_msb, data..., 0xE7]
 * Uses atomic buffer copy to prevent corruption during transmission
 */
int send_dmx_packet() {
    if (serial_fd < 0) {
        return -1;
    }
    
    if (is_sending) {
        // Skip this send if still sending previous packet
        return 0;
    }
    
    is_sending = 1;
    
    // ATOMIC SWAP: Copy write buffer to read buffer
    // This is the ONLY place the read buffer is updated
    memcpy(dmx_universe, dmx_universe_write, DMX_UNIVERSE_SIZE + 1);
    
    // Build packet: header (5 bytes) + data + footer (1 byte)
    unsigned char packet[5 + (DMX_UNIVERSE_SIZE + 1) + 1];
    int offset = 0;
    
    packet[offset++] = START_OF_MSG;
    packet[offset++] = SEND_DMX;
    packet[offset++] = (DMX_UNIVERSE_SIZE + 1) & 0xFF;        // Length LSB (513)
    packet[offset++] = ((DMX_UNIVERSE_SIZE + 1) >> 8) & 0xFF; // Length MSB
    memcpy(packet + offset, dmx_universe, DMX_UNIVERSE_SIZE + 1); // DMX data (atomic copy)
    offset += DMX_UNIVERSE_SIZE + 1;
    packet[offset++] = END_OF_MSG;
    
    // Write packet (blocking write for reliability)
    ssize_t written = write(serial_fd, packet, offset);
    if (written != offset) {
        fprintf(stderr, "ERROR: Failed to write complete packet (wrote %zd of %d)\n", written, offset);
        is_sending = 0;
        return -1;
    }
    
    // Flush to ensure data is sent immediately
    tcdrain(serial_fd);
    
    // Clear is_sending immediately after drain completes
    // The drain() call ensures data is transmitted before returning
    // We don't need to wait - the next send will be scheduled by the timer
    is_sending = 0;
    return 0;
}

/**
 * Process JSON command from stdin
 * Expected format: {"channels":{"1":255,"2":128,...}}
 */
void process_command(char *json_line) {
    // Simple JSON parsing - extract channel values
    int has_updates = 0;
    
    // Look for "channels" object
    char *channels_start = strstr(json_line, "\"channels\"");
    if (!channels_start) {
        fprintf(stdout, "{\"error\":\"No channels found\"}\n");
        fflush(stdout);
        return;
    }
    
    // Find the opening brace of the channels object
    char *obj_start = strchr(channels_start, '{');
    if (!obj_start) {
        fprintf(stdout, "{\"error\":\"Invalid channels object format\"}\n");
        fflush(stdout);
        return;
    }
    obj_start++; // Move past '{'

    // Parse channel:value pairs
    // Format: "1":255,"2":128
    char *ptr = obj_start;
    while (*ptr && *ptr != '}') {
        // Find channel number
        if (*ptr == '"') {
            ptr++; // Move past '"'
            int channel = atoi(ptr);
            if (channel >= 1 && channel <= DMX_UNIVERSE_SIZE) {
                // Find the value
                while (*ptr && *ptr != ':') ptr++;
                if (*ptr == ':') {
                    ptr++; // Move past ':'
                    int value = atoi(ptr);
                    if (value >= 0 && value <= 255) {
                        dmx_universe_write[channel] = (unsigned char)value;
                        has_updates = 1;
                    }
                }
            }
        }
        // Move to next key-value pair or end of object
        while (*ptr && *ptr != ',' && *ptr != '}') ptr++;
        if (*ptr == ',') ptr++; // Move past ','
    }
    
    if (has_updates) {
        // Update start code (always 0x00 for DMX)
        dmx_universe_write[0] = 0x00;
        
        fprintf(stdout, "{\"status\":\"updated\"}\n");
    } else {
        fprintf(stdout, "{\"status\":\"ok\"}\n");
    }
    fflush(stdout);
}

/**
 * Main loop: 
 * - Read commands from stdin (non-blocking)
 * - Send DMX packets at fixed rate (blocking, precise timing)
 */
int main(int argc, char *argv[]) {
    if (argc < 2) {
        fprintf(stderr, "Usage: %s <device_path> [refresh_rate_hz] [--test]\n", argv[0]);
        fprintf(stderr, "Example: %s /dev/tty.usbserial-A50285BI 40\n", argv[0]);
        fprintf(stderr, "Example: %s /dev/tty.usbserial-A50285BI 40 --test\n", argv[0]);
        return 1;
    }
    
    // Parse refresh rate if provided
    if (argc >= 3) {
        // Check if it's --test flag
        if (strcmp(argv[2], "--test") == 0) {
            test_mode = 1;
            refresh_rate = DEFAULT_REFRESH_RATE;
        } else {
            refresh_rate = atoi(argv[2]);
            if (refresh_rate < 1 || refresh_rate > 100) {
                fprintf(stderr, "ERROR: Refresh rate must be between 1 and 100 Hz\n");
                return 1;
            }
        }
    }
    
    // Check for --test flag in any argument
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--test") == 0) {
            test_mode = 1;
            break;
        }
    }
    
    // Set up signal handlers
    signal(SIGINT, signal_handler);
    signal(SIGTERM, signal_handler);
    
    // Set stdout to unbuffered for immediate output (do this FIRST)
    setbuf(stdout, NULL);
    setbuf(stderr, NULL);
    
    fprintf(stderr, "DMX Bridge starting on %s at %d Hz\n", argv[1], refresh_rate);
    fflush(stderr);
    
    // Open DMX port
    if (open_dmx_port(argv[1]) != 0) {
        fprintf(stderr, "ERROR: Failed to open DMX port\n");
        fflush(stderr);
        return 1;
    }
    
    fprintf(stderr, "DMX port opened successfully\n");
    fflush(stderr);
    
    // Initialize DMX universe (start code + 512 channels)
    dmx_universe[0] = 0x00; // DMX start code
    dmx_universe_write[0] = 0x00;
    
    // Initialize test mode
    if (test_mode) {
        memset(dmx_universe_write + 1, 0, DMX_UNIVERSE_SIZE); // All channels off
        test_last_toggle = get_time_ms();
        test_channel_value = 0;
        fprintf(stderr, "🧪 TEST MODE: Blinking channel 210\n");
    }
    
    fprintf(stderr, "DMX Bridge started on %s at %d Hz%s\n", argv[1], refresh_rate, test_mode ? " (TEST MODE)" : "");
    fprintf(stdout, "{\"status\":\"ready\",\"rate\":%d}\n", refresh_rate);
    fflush(stdout);
    fflush(stderr);
    
    // Calculate send interval in milliseconds
    long send_interval_ms = 1000 / refresh_rate;
    long next_send_time = get_time_ms();
    
    // Make stdin non-blocking
    int flags = fcntl(STDIN_FILENO, F_GETFL, 0);
    fcntl(STDIN_FILENO, F_SETFL, flags | O_NONBLOCK);
    
    // Main loop: precise timing for sends, non-blocking stdin reads
    char buffer[BUFFER_SIZE];
    int buffer_pos = 0;
    
    while (is_running) {
        long current_time = get_time_ms();
        
        // Test mode: Toggle channel 210 every 500ms
        if (test_mode) {
            if (current_time - test_last_toggle >= 500) {
                test_channel_value = test_channel_value == 0 ? 255 : 0;
                dmx_universe_write[210] = test_channel_value;
                test_last_toggle = current_time;
                fprintf(stderr, "🧪 Channel 210: %d\n", test_channel_value);
            }
        }
        
        // Check if it's time to send a packet
        if (current_time >= next_send_time) {
            send_dmx_packet();
            next_send_time = current_time + send_interval_ms;
        }
        
        // Try to read from stdin (non-blocking)
        fd_set read_fds;
        struct timeval timeout;
        
        FD_ZERO(&read_fds);
        FD_SET(STDIN_FILENO, &read_fds);
        
        // Calculate timeout until next send
        long time_until_send = next_send_time - get_time_ms();
        if (time_until_send < 0) time_until_send = 0;
        if (time_until_send > send_interval_ms) time_until_send = send_interval_ms;
        
        timeout.tv_sec = time_until_send / 1000;
        timeout.tv_usec = (time_until_send % 1000) * 1000;
        
        int ready = select(STDIN_FILENO + 1, &read_fds, NULL, NULL, &timeout);
        
        if (ready > 0 && FD_ISSET(STDIN_FILENO, &read_fds)) {
            ssize_t bytes_read = read(STDIN_FILENO, buffer + buffer_pos, BUFFER_SIZE - buffer_pos - 1);
            
            if (bytes_read <= 0) {
                if (bytes_read == 0) {
                    // EOF - stdin closed
                    break;
                }
                if (errno != EAGAIN && errno != EWOULDBLOCK) {
                    fprintf(stderr, "ERROR: Read error: %s\n", strerror(errno));
                    break;
                }
            } else {
                buffer_pos += bytes_read;
                buffer[buffer_pos] = '\0';
                
                // Process complete lines (ending with \n)
                char *line_start = buffer;
                char *newline;
                while ((newline = strchr(line_start, '\n')) != NULL) {
                    *newline = '\0';
                    process_command(line_start);
                    line_start = newline + 1;
                }
                
                // Move remaining data to start of buffer
                int remaining = buffer_pos - (line_start - buffer);
                if (remaining > 0) {
                    memmove(buffer, line_start, remaining);
                    buffer_pos = remaining;
                } else {
                    buffer_pos = 0;
                }
            }
        }
        
        // Calculate time until next send and sleep precisely
        long time_until_next = next_send_time - get_time_ms();
        if (time_until_next > 0) {
            struct timespec sleep_time;
            sleep_time.tv_sec = time_until_next / 1000;
            sleep_time.tv_nsec = (time_until_next % 1000) * 1000000;
            nanosleep(&sleep_time, NULL);
        }
    }
    
    // Cleanup: send blackout
    memset(dmx_universe_write + 1, 0, DMX_UNIVERSE_SIZE);
    send_dmx_packet();
    
    if (serial_fd >= 0) {
        close(serial_fd);
    }
    
    fprintf(stderr, "DMX Bridge stopped\n");
    return 0;
}

