const { SerialPort } = require('serialport');
const EventEmitter = require('events');

/**
 * DMX USB Pro Controller Library
 * 
 * @description A professional library for controlling DMX USB Pro and compatible devices
 * (including Intech DMX USB Pro) that use the dual-baud Enttec protocol.
 * 
 * @version 1.0.0
 * @author dmx-usb-pro contributors
 * @license MIT
 * @copyright 2024
 * 
 * @features
 * - Automatic device initialization with 9600 baud control protocol
 * - High-speed DMX transmission at 250000 baud
 * - 512 channel DMX universe support
 * - Event-driven architecture
 * - Clean shutdown handling
 * - Error recovery
 * - Cross-platform support (Windows, macOS, Linux)
 * 
 * @example
 * const DmxUsbPro = require('dmx-usb-pro');
 * 
 * const dmx = new DmxUsbPro({ autoDetect: true });
 * await dmx.initialize();
 * dmx.setChannel(1, 255);
 * dmx.startTransmission();
 */
class DmxUsbPro extends EventEmitter {
    constructor(options = {}) {
        super();
        
        this.devicePath = options.devicePath;
        this.autoDetect = options.autoDetect !== false; // Default true
        this.refreshRate = options.refreshRate || 40; // Hz (default 40Hz)
        // Note: At 250000 baud, a 518-byte packet takes ~20ms to transmit
        // 40 Hz = 25ms interval, leaving ~5ms margin
        // Recursive setTimeout provides accurate timing and self-correction
        this.debug = options.debug || false;
        
        // Internal state
        this.controlPort = null;
        this.dmxPort = null;
        this.isInitialized = false;
        this.isTransmitting = false;
        this.transmissionTimeout = null;
        
        // DMX Universe (513 bytes: start code + 512 channels)
        // Using double-buffer to prevent race conditions
        this.dmxUniverse = Buffer.alloc(513);
        this.dmxUniverse[0] = 0x00; // DMX start code
        this.dmxUniverseWrite = Buffer.alloc(513); // Write buffer
        this.dmxUniverseWrite[0] = 0x00;
        
        // Track if we're currently sending to prevent buffer corruption
        this.isSending = false;
        this.clearSendingTimeout = null; // Track timeout that clears isSending flag
        
        // Statistics for debugging
        this.stats = {
            setChannelsCalls: 0,
            bufferSwaps: 0,
            packetsSent: 0,
            skippedSwaps: 0,
            lastLogTime: Date.now() // Initialize to now so first log happens after 5 seconds
        };
        
        // Start stats logging interval (independent of setChannels calls)
        // This ensures we see stats even if setChannels isn't being called
        this.statsInterval = setInterval(() => {
            const now = Date.now();
            const elapsed = (now - this.stats.lastLogTime) / 1000;
            if (elapsed >= 5) {
                const callsPerSec = elapsed > 0 ? (this.stats.setChannelsCalls / elapsed).toFixed(1) : '0.0';
                const swapsPerSec = elapsed > 0 ? (this.stats.bufferSwaps / elapsed).toFixed(1) : '0.0';
                const packetsPerSec = elapsed > 0 ? (this.stats.packetsSent / elapsed).toFixed(1) : '0.0';
                console.log(`📊 [USB-Pro] Stats (${elapsed.toFixed(1)}s): setChannels=${callsPerSec}/s, swaps=${swapsPerSec}/s, packets=${packetsPerSec}/s, skipped=${this.stats.skippedSwaps}`);
                
                // Reset counters
                this.stats.setChannelsCalls = 0;
                this.stats.bufferSwaps = 0;
                this.stats.packetsSent = 0;
                this.stats.skippedSwaps = 0;
                this.stats.lastLogTime = now;
            }
        }, 5000);
        
        // Device info
        this.deviceInfo = null;
    }

    /**
     * Initialize the DMX USB Pro device
     * @returns {Promise<void>}
     */
    async initialize() {
        try {
            this.log('🔧 Initializing DMX USB Pro...');
            
            // Auto-detect device if no path provided
            if (!this.devicePath && this.autoDetect) {
                this.devicePath = await this.detectDevice();
            }
            
            if (!this.devicePath) {
                throw new Error('No device path provided and auto-detection failed');
            }
            
            // Step 1: Initialize device with control protocol
            await this.initializeControlProtocol();
            
            // Step 2: Open DMX data port
            await this.initializeDmxPort();
            
            this.isInitialized = true;
            this.log('✅ DMX USB Pro initialized successfully');
            this.emit('ready');
            
        } catch (error) {
            this.log('❌ Initialization failed:', error.message);
            this.emit('error', error);
            throw error;
        }
    }

    /**
     * Auto-detect DMX USB Pro devices
     * @returns {Promise<string>} Device path
     */
    async detectDevice() {
        const { SerialPort } = require('serialport');
        
        try {
            const ports = await SerialPort.list();
            
            // Look for FTDI devices (common for DMX USB Pro)
            const dmxPorts = ports.filter(port => 
                port.manufacturer?.includes('FTDI') ||
                port.manufacturer?.includes('ENTTEC') ||
                port.productId === '6001' ||
                port.path.includes('usbserial')
            );
            
            if (dmxPorts.length === 0) {
                throw new Error('No DMX USB Pro devices found');
            }
            
            if (dmxPorts.length > 1) {
                this.log('⚠️ Multiple DMX devices found, using first one:', dmxPorts[0].path);
            }
            
            return dmxPorts[0].path;
            
        } catch (error) {
            throw new Error(`Device detection failed: ${error.message}`);
        }
    }

    /**
     * Initialize control protocol (9600 baud)
     * @returns {Promise<void>}
     */
    async initializeControlProtocol() {
        this.log('📡 Opening control port (9600 baud)...');
        
        this.controlPort = new SerialPort({
            path: this.devicePath,
            baudRate: 9600,
            dataBits: 8,
            stopBits: 1,
            parity: 'none'
        });

        await new Promise((resolve, reject) => {
            this.controlPort.on('open', resolve);
            this.controlPort.on('error', reject);
        });

        // Get device parameters
        const paramsReceived = await this.getDeviceParameters();
        
        // Close control port
        this.controlPort.close();
        this.controlPort = null;
        
        if (!paramsReceived) {
            throw new Error('Device did not respond to parameter request');
        }
    }

    /**
     * Get device parameters via control protocol
     * @returns {Promise<boolean>}
     */
    async getDeviceParameters() {
        return new Promise((resolve) => {
            const getParamsPacket = Buffer.from([
                0x7E,  // Start of message
                0x03,  // Label: GET_WIDGET_PARAMS
                0x00,  // Data length LSB
                0x00,  // Data length MSB
                0xE7   // End of message
            ]);
            
            let responseReceived = false;
            
            const dataHandler = (data) => {
                if (data.length >= 5 && data[0] === 0x7E && data[1] === 0x03) {
                    this.log('✅ Device parameters received');
                    
                    // Parse device info if enough data
                    if (data.length >= 10) {
                        this.deviceInfo = {
                            firmware: {
                                lsb: data[5],
                                msb: data[6]
                            },
                            breakTime: data[7],
                            mabTime: data[8],
                            refreshRate: data[9]
                        };
                        this.log(`📋 Firmware: ${this.deviceInfo.firmware.msb}.${this.deviceInfo.firmware.lsb}`);
                    }
                    
                    responseReceived = true;
                    this.controlPort.removeListener('data', dataHandler);
                    resolve(true);
                }
            };
            
            this.controlPort.on('data', dataHandler);
            this.controlPort.write(getParamsPacket);
            
            // Timeout after 1 second
            setTimeout(() => {
                if (!responseReceived) {
                    this.controlPort.removeListener('data', dataHandler);
                    resolve(false);
                }
            }, 1000);
        });
    }

    /**
     * Initialize DMX data port (250000 baud)
     * @returns {Promise<void>}
     */
    async initializeDmxPort() {
        this.log('📡 Opening DMX data port (250000 baud)...');
        
        this.dmxPort = new SerialPort({
            path: this.devicePath,
            baudRate: 250000,
            dataBits: 8,
            stopBits: 2,
            parity: 'none'
        });

        await new Promise((resolve, reject) => {
            this.dmxPort.on('open', () => {
                this.log('✅ DMX data port ready');
                resolve();
            });
            this.dmxPort.on('error', reject);
        });
    }

    /**
     * Set a DMX channel value
     * @param {number} channel - Channel number (1-512)
     * @param {number} value - Channel value (0-255)
     */
    setChannel(channel, value) {
        if (channel < 1 || channel > 512) {
            throw new Error('Channel must be between 1 and 512');
        }
        if (value < 0 || value > 255) {
            throw new Error('Value must be between 0 and 255');
        }
        
        // Update both buffers for consistency (double-buffering)
        const roundedValue = Math.round(value);
        this.dmxUniverse[channel] = roundedValue;
        this.dmxUniverseWrite[channel] = roundedValue;
        this.emit('channelChanged', { channel, value: roundedValue });
    }

    /**
     * Set multiple channels at once
     * @param {Object} channels - Object with channel: value pairs
     * 
     * Note: This method is called very frequently (100+ FPS from Merge).
     * This method ONLY updates the write buffer. The timer-based sendDmxPacket()
     * will atomically swap and send when ready. This decouples update rate from send rate.
     */
    setChannels(channels) {
        this.stats.setChannelsCalls++;
        
        // Update write buffer only (never touches read buffer)
        // The timer will atomically swap this to the read buffer when sending
        Object.entries(channels).forEach(([channel, value]) => {
            const ch = parseInt(channel);
            if (ch >= 1 && ch <= 512) {
                this.dmxUniverseWrite[ch] = Math.max(0, Math.min(255, Math.round(value)));
            }
        });
        
        // Emit events for updated channels
        Object.entries(channels).forEach(([channel, value]) => {
            this.emit('channelChanged', { channel: parseInt(channel), value: Math.round(value) });
        });
    }

    /**
     * Get a channel value
     * @param {number} channel - Channel number (1-512)
     * @returns {number} Channel value (0-255)
     */
    getChannel(channel) {
        if (channel < 1 || channel > 512) {
            throw new Error('Channel must be between 1 and 512');
        }
        return this.dmxUniverse[channel];
    }

    /**
     * Set all channels to zero
     */
    blackout() {
        for (let i = 1; i <= 512; i++) {
            this.dmxUniverse[i] = 0;
        }
        this.emit('blackout');
    }

    /**
     * Recursive function to send DMX packets at the configured refresh rate
     * Uses setTimeout instead of setInterval for more accurate timing
     */
    _scheduleNextPacket() {
        if (!this.isTransmitting) {
            if (this.debug) {
                this.log('⏹️ _scheduleNextPacket: transmission stopped');
            }
            return; // Stop recursion if transmission was stopped
        }
        
        const intervalMs = Math.round(1000 / this.refreshRate);
        
        if (this.debug) {
            this.log(`⏰ _scheduleNextPacket: calling sendDmxPacket() (interval=${intervalMs}ms, rate=${this.refreshRate}Hz)`);
        }
        
        // Send packet now
        this.sendDmxPacket();
        
        // Schedule next packet
        this.transmissionTimeout = setTimeout(() => {
            this._scheduleNextPacket();
        }, intervalMs);
    }

    /**
     * Start DMX transmission
     * Begins sending DMX packets at the configured refresh rate using recursive setTimeout
     */
    startTransmission() {
        if (!this.isInitialized) {
            throw new Error('Device not initialized. Call initialize() first.');
        }
        
        if (this.isTransmitting) {
            this.log('⚠️ Transmission already active');
            return;
        }
        
        this.isTransmitting = true;
        
        // Start the recursive packet sending
        this._scheduleNextPacket();
        
        this.log(`🎬 DMX transmission started (${this.refreshRate}Hz)`);
        this.emit('transmissionStarted');
    }

    /**
     * Stop DMX transmission
     */
    stopTransmission() {
        if (!this.isTransmitting) {
            return;
        }
        
        this.isTransmitting = false;
        
        if (this.transmissionTimeout) {
            clearTimeout(this.transmissionTimeout);
            this.transmissionTimeout = null;
        }
        
        // Clear any pending clearSending timeout
        if (this.clearSendingTimeout) {
            clearTimeout(this.clearSendingTimeout);
            this.clearSendingTimeout = null;
        }
        
        // Send final blackout packet
        this.sendBlackoutPacket();
        
        this.log('🛑 DMX transmission stopped');
        this.emit('transmissionStopped');
    }

    /**
     * Send a single DMX packet
     * Called by the timer at the configured refresh rate.
     * 
     * Architecture:
     * 1. Atomically swap write buffer to read buffer (this is the only place this happens)
     * 2. Create snapshot of read buffer for packet construction
     * 3. Send packet
     * 
     * This decouples setChannels() (which can be called at any rate) from the send rate.
     * The timer controls when packets are sent, setChannels() just updates the universe.
     */
    sendDmxPacket() {
        if (!this.dmxPort || !this.dmxPort.isOpen) {
            this.log('❌ DMX port not open');
            return;
        }
        
        // Skip if already sending - prevents queue buildup
        if (this.isSending) {
            this.stats.skippedSwaps++;
            if (this.debug) {
                this.log(`⏭️ Skipping packet (isSending=true), skipped=${this.stats.skippedSwaps}`);
            }
            return;
        }
        
        // Mark as sending to prevent concurrent sends
        this.isSending = true;
        this.stats.bufferSwaps++; // Count each send as a buffer swap
        
        if (this.debug) {
            this.log(`📦 Starting packet send (bufferSwaps=${this.stats.bufferSwaps})`);
        }
        
        // Use setImmediate to make packet construction non-blocking
        // This ensures the recursive setTimeout can continue scheduling without delay
        setImmediate(() => {
            try {
                // ATOMIC SWAP: Copy write buffer to read buffer
                // This is the ONLY place the read buffer is updated
                // This ensures setChannels() never interferes with sending
                this.dmxUniverseWrite.copy(this.dmxUniverse);
                
                // Create snapshot of read buffer for packet construction
                // This ensures we send a consistent frame
                const universeSnapshot = Buffer.from(this.dmxUniverse);
                
                // Build packet more efficiently using Buffer.allocUnsafe
                const packetLength = 5 + universeSnapshot.length; // Header (5) + data + footer (1)
                const dmxPacket = Buffer.allocUnsafe(packetLength);
                let offset = 0;
                
                dmxPacket[offset++] = 0x7E;                    // Start of message
                dmxPacket[offset++] = 0x06;                    // Label: SEND_DMX
                dmxPacket[offset++] = universeSnapshot.length & 0xFF;     // Length LSB
                dmxPacket[offset++] = (universeSnapshot.length >> 8) & 0xFF; // Length MSB
                universeSnapshot.copy(dmxPacket, offset);       // DMX data (atomic snapshot)
                offset += universeSnapshot.length;
                dmxPacket[offset++] = 0xE7;                    // End of message
                
                // Calculate minimum time needed for packet transmission
                // Packet size: 518 bytes (5 header + 513 data)
                // At 250000 baud: 518 bytes * 8 bits = 4144 bits
                // Transmission time: 4144 / 250000 = ~16.6ms + overhead ≈ 20ms
                const packetTransmissionTime = Math.ceil((dmxPacket.length * 8) / 250000 * 1000) + 2; // Add 2ms overhead
                
                // Helper function to clear isSending flag after transmission
                // Only one timeout should be active at a time
                const clearSendingFlag = () => {
                    // Clear any existing timeout
                    if (this.clearSendingTimeout) {
                        clearTimeout(this.clearSendingTimeout);
                        this.clearSendingTimeout = null;
                    }
                    this.isSending = false;
                };
                
                // Track whether buffer was full to avoid double timeouts
                let bufferWasFull = false;
                
                // Write packet - serialport.write() returns false if buffer is full
                // The callback fires when data is written to kernel buffer (not when transmitted)
                const written = this.dmxPort.write(dmxPacket, (err) => {
                    if (err && this.debug) {
                        this.log('⚠️ Write error:', err.message);
                    }
                    // Wait for packet to actually transmit before clearing flag
                    // This prevents overlapping packets which cause flickering
                    // Only set timeout if buffer wasn't full (drain callback will handle that case)
                    if (!bufferWasFull) {
                        this.clearSendingTimeout = setTimeout(clearSendingFlag, packetTransmissionTime);
                    }
                });
                
                // If write returned false, buffer is full - wait for drain
                if (written === false) {
                    bufferWasFull = true;
                    if (this.debug) {
                        console.log('⚠️ [USB-Pro] Serial buffer full, waiting for drain...');
                    }
                    // Wait for drain before allowing next send
                    if (this.dmxPort.drain) {
                        this.dmxPort.drain((err) => {
                            if (err && this.debug) {
                                this.log('⚠️ Drain error:', err.message);
                            }
                            // Wait for packet to transmit after drain completes
                            // This is the ONLY timeout that should fire when buffer was full
                            this.clearSendingTimeout = setTimeout(clearSendingFlag, packetTransmissionTime);
                        });
                    } else {
                        // No drain method - wait for transmission time
                        this.clearSendingTimeout = setTimeout(clearSendingFlag, packetTransmissionTime);
                    }
                }
                
                this.stats.packetsSent++;
                this.emit('packetSent', { size: dmxPacket.length });
                
                if (this.debug) {
                    // Use a faster method to count active channels (avoid Array.from/filter blocking)
                    let activeChannels = 0;
                    for (let i = 1; i < universeSnapshot.length; i++) {
                        if (universeSnapshot[i] > 0) activeChannels++;
                    }
                    this.log(`📤 Packet sent: ${activeChannels} active channels, size=${dmxPacket.length}, written=${written}`);
                }
            } catch (err) {
                // Clear any pending timeout
                if (this.clearSendingTimeout) {
                    clearTimeout(this.clearSendingTimeout);
                    this.clearSendingTimeout = null;
                }
                this.isSending = false;
                this.log('❌ Error building/sending packet:', err.message);
            }
        });
    }

    /**
     * Send blackout packet (all channels = 0)
     */
    sendBlackoutPacket() {
        const blackoutUniverse = Buffer.alloc(513, 0);
        const packet = Buffer.concat([
            Buffer.from([0x7E, 0x06]),
            Buffer.from([blackoutUniverse.length & 0xFF, (blackoutUniverse.length >> 8) & 0xFF]),
            blackoutUniverse,
            Buffer.from([0xE7])
        ]);
        
        if (this.dmxPort && this.dmxPort.isOpen) {
            this.dmxPort.write(packet);
            this.log('📴 Blackout packet sent');
        }
    }

    /**
     * Close all connections and cleanup
     */
    async close() {
        this.log('🔒 Closing DMX USB Pro...');
        
        // Stop stats interval
        if (this.statsInterval) {
            clearInterval(this.statsInterval);
            this.statsInterval = null;
        }
        
        // Stop transmission
        this.stopTransmission();
        
        // Close ports
        const closePromises = [];
        
        if (this.dmxPort && this.dmxPort.isOpen) {
            closePromises.push(new Promise((resolve) => {
                this.dmxPort.close(() => resolve());
            }));
        }
        
        if (this.controlPort && this.controlPort.isOpen) {
            closePromises.push(new Promise((resolve) => {
                this.controlPort.close(() => resolve());
            }));
        }
        
        await Promise.all(closePromises);
        
        this.isInitialized = false;
        this.log('✅ DMX USB Pro closed');
        this.emit('closed');
    }

    /**
     * Internal logging
     * @param {...any} args - Log arguments
     */
    log(...args) {
        if (this.debug) {
            console.log('[DMX-USB-Pro]', ...args);
        }
    }

    /**
     * Get current device status
     * @returns {Object} Status information
     */
    getStatus() {
        return {
            isInitialized: this.isInitialized,
            isTransmitting: this.isTransmitting,
            devicePath: this.devicePath,
            refreshRate: this.refreshRate,
            deviceInfo: this.deviceInfo
        };
    }
}

module.exports = DmxUsbPro; 
