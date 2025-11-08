# DMX USB Pro Bridge - C Program

A simple C program that acts as a bridge between Node.js and the USB DMX Pro device.

## Why?

- **Lower latency**: Direct C code eliminates JavaScript event loop delays
- **More reliable timing**: OS-level scheduling without Node.js overhead
- **Simpler USB handling**: Direct serial port access without Node.js abstractions
- **Isolation**: If the C program crashes, Node.js continues running

## Building

```bash
# Compile the C program
make

# Or manually:
gcc -Wall -O2 -o dmx-bridge dmx-bridge.c
```

## Usage

### Standalone

```bash
./dmx-bridge /dev/tty.usbserial-A50285BI
```

### From Node.js

The program reads JSON commands from stdin and writes responses to stdout:

```javascript
const { spawn } = require('child_process');

const bridge = spawn('./dmx-bridge', ['/dev/tty.usbserial-A50285BI']);

bridge.stdout.on('data', (data) => {
  const response = JSON.parse(data.toString());
  console.log('Bridge response:', response);
});

// Send DMX channels
const command = JSON.stringify({
  channels: {
    "1": 255,
    "2": 128,
    "3": 64
  }
});

bridge.stdin.write(command + '\n');
```

## Protocol

### Input (stdin)
JSON object with channel values:
```json
{"channels":{"1":255,"2":128,"3":64}}
```

### Output (stdout)
JSON status responses:
```json
{"status":"ready"}
{"status":"ok"}
{"error":"Failed to send packet"}
```

## Architecture

```
Node.js → stdin/stdout → C Bridge → Serial Port → USB DMX Pro
```

The C program:
1. Opens the serial port at 250000 baud
2. Reads JSON commands from stdin
3. Sends DMX packets to the device
4. Writes status to stdout

## Advantages

- **No compilation needed for Node.js**: The C program is pre-compiled
- **Simple IPC**: stdin/stdout is the simplest form of inter-process communication
- **Easy to debug**: Can test the C program independently
- **Better timing**: C code has more predictable execution timing

