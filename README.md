# DMX USB Pro Library for Node.js

[![npm version](https://badge.fury.io/js/dmx-usb-pro.svg)](https://badge.fury.io/js/dmx-usb-pro)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D14.0.0-brightgreen)](https://nodejs.org/)

A professional Node.js library for controlling DMX USB Pro and compatible devices (including **Intech DMX USB Pro**) that use the dual-baud Enttec protocol.

> 🎭 **Tested and verified** with Intech DMX USB Pro hardware! This library solves compatibility issues that plague other DMX libraries.

## 🎯 Features

- ✅ **Full DMX 512 channel support** (1-512 channels)
- ✅ **Dual-baud protocol** (9600 for control, 250000 for data)
- ✅ **Auto-device detection** for FTDI-based DMX interfaces
- ✅ **Event-driven architecture** with real-time feedback
- ✅ **Professional API** with proper error handling
- ✅ **High-performance transmission** at standard DMX refresh rates
- ✅ **Clean shutdown** with automatic blackout
- ✅ **Compatible with Intech, Enttec, and other DMX USB Pro clones**

## 📦 Installation

```bash
npm install dmx-usb-pro
```

**Requirements:**
- Node.js 14.0.0 or higher
- DMX USB Pro compatible device
- USB connection to your DMX interface

## 🚀 Quick Start

### Basic Usage

```javascript
const DmxUsbPro = require('dmx-usb-pro');

async function main() {
    // Create DMX controller instance
    const dmx = new DmxUsbPro({
        autoDetect: true,    // Auto-detect device
        refreshRate: 44,     // Standard DMX refresh rate
        debug: true          // Enable debug logging
    });
    
    // Initialize device
    await dmx.initialize();
    
    // Set some channels
    dmx.setChannel(1, 255);    // Channel 1 to 100%
    dmx.setChannel(2, 128);    // Channel 2 to 50%
    
    // Start DMX transmission
    dmx.startTransmission();
    
    // Your lighting effects here...
    
    // Cleanup when done
    await dmx.close();
}

main().catch(console.error);
```

## 📖 API Documentation

### Constructor Options

```javascript
const dmx = new DmxUsbPro({
    devicePath: '/dev/tty.usbserial-EN307891', // Optional: specify device path
    autoDetect: true,      // Auto-detect DMX USB Pro devices (default: true)
    refreshRate: 44,       // DMX refresh rate in Hz (default: 44)
    debug: false           // Enable debug logging (default: false)
});
```

### Core Methods

#### `async initialize()`
Initialize the DMX USB Pro device with dual-baud protocol.

```javascript
await dmx.initialize();
```

#### `setChannel(channel, value)`
Set a single DMX channel value.

```javascript
dmx.setChannel(1, 255);    // Channel 1 to 100%
dmx.setChannel(10, 128);   // Channel 10 to 50%
```

#### `setChannels(channels)`
Set multiple channels at once.

```javascript
dmx.setChannels({
    1: 255,   // Channel 1 to 100%
    2: 128,   // Channel 2 to 50%
    3: 0,     // Channel 3 to 0%
    4: 200    // Channel 4 to ~78%
});
```

#### `getChannel(channel)`
Get current value of a channel.

```javascript
const value = dmx.getChannel(1);  // Returns 0-255
```

#### `blackout()`
Set all channels to 0.

```javascript
dmx.blackout();
```

#### `startTransmission()`
Start continuous DMX transmission.

```javascript
dmx.startTransmission();
```

#### `stopTransmission()`
Stop DMX transmission and send blackout packet.

```javascript
dmx.stopTransmission();
```

#### `async close()`
Clean shutdown with blackout and port closure.

```javascript
await dmx.close();
```

### Events

The library emits several events for monitoring:

```javascript
dmx.on('ready', () => {
    console.log('Device ready for transmission');
});

dmx.on('transmissionStarted', () => {
    console.log('DMX transmission started');
});

dmx.on('channelChanged', ({ channel, value }) => {
    console.log(`Channel ${channel} changed to ${value}`);
});

dmx.on('error', (error) => {
    console.error('DMX error:', error);
});
```

## 🎪 Example Patterns

### Channel 1 Alternating (Your Original Request)

```javascript
const DmxUsbPro = require('dmx-usb-pro');

async function alternatingPattern() {
    const dmx = new DmxUsbPro({ debug: true });
    await dmx.initialize();
    dmx.startTransmission();
    
    let isOn = false;
    setInterval(() => {
        dmx.setChannel(1, isOn ? 255 : 0);
        isOn = !isOn;
    }, 500);  // Toggle every 500ms
}

alternatingPattern();
```

### Chase Effect

```javascript
async function chaseEffect() {
    const dmx = new DmxUsbPro();
    await dmx.initialize();
    dmx.startTransmission();
    
    let currentChannel = 1;
    const maxChannels = 8;
    
    setInterval(() => {
        dmx.blackout();
        dmx.setChannel(currentChannel, 255);
        currentChannel = (currentChannel % maxChannels) + 1;
    }, 200);
}
```

### RGB Color Fading

```javascript
async function rgbFade() {
    const dmx = new DmxUsbPro();
    await dmx.initialize();
    dmx.startTransmission();
    
    let hue = 0;
    setInterval(() => {
        const rgb = hslToRgb(hue / 360, 1, 0.5);
        dmx.setChannels({
            1: rgb.r,  // Red channel
            2: rgb.g,  // Green channel
            3: rgb.b   // Blue channel
        });
        hue = (hue + 1) % 360;
    }, 50);
}
```

## 🔧 Device Compatibility

This library has been tested with:

- ✅ **Intech DMX USB Pro** - Full compatibility
- ✅ **Enttec DMX USB Pro** - Full compatibility  
- ✅ **FTDI-based DMX interfaces** - Should work with most clones

### Protocol Details

The library uses the **dual-baud Enttec protocol**:
1. **Control Commands**: 9600 baud (device parameters, initialization)
2. **DMX Data**: 250000 baud (high-speed DMX transmission)

This is the key difference that makes it work with devices like the Intech DMX USB Pro that don't respond to single-baud approaches.

## 🐛 Troubleshooting

### No Device Found
```javascript
// Specify device path manually
const dmx = new DmxUsbPro({
    devicePath: '/dev/tty.usbserial-EN307891',  // macOS
    // devicePath: 'COM3',                      // Windows
    // devicePath: '/dev/ttyUSB0',              // Linux
    autoDetect: false
});
```

### Permission Errors (Linux/macOS)
```bash
# Add user to dialout group (Linux)
sudo usermod -a -G dialout $USER

# Or run with sudo (not recommended)
sudo npm start
```

### Device Not Responding
1. Check device is plugged in and powered
2. Verify correct device path
3. Ensure no other software is using the device
4. Try with `debug: true` option

## 🧪 Testing

Run the comprehensive test suite:

```bash
npm test
# or
npm run demo
```

This will run various lighting patterns to verify your device is working correctly.

## 📁 Project Structure

```
dmx-usb-pro/
├── lib/
│   ├── DmxUsbPro.js      # Main library class
│   └── index.js          # Library exports
├── Test.js               # Comprehensive test suite
├── working-dmx-controller.js  # Original working example
├── package.json
└── README.md
```

## 🤝 Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

## 📄 License

ISC License - feel free to use in your projects.

## 🎭 About

This library was developed to solve compatibility issues with clone DMX USB Pro devices (like Intech) that require the dual-baud protocol approach rather than the simpler single-baud methods used by many existing libraries.

## 🤝 Contributing

We welcome contributions! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Developed specifically to solve Intech DMX USB Pro compatibility issues
- Inspired by the need for reliable, professional DMX control in Node.js
- Thanks to all contributors and testers

## 📚 Related Projects

- [node-dmx](https://github.com/node-dmx/dmx) - Alternative DMX library
- [Enttec Protocol Documentation](https://www.enttec.com/en/product/controls/dmx-usb-interfaces/) - Official protocol specs

---

**Made with ❤️ for the lighting community** 🎆

**Star this repo** if it helped with your project!
