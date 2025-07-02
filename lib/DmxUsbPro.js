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
        this.refreshRate = options.refreshRate || 44; // Hz (DMX standard ~44Hz)
        this.debug = options.debug || false;
        
        // Internal state
        this.controlPort = null;
        this.dmxPort = null;
        this.isInitialized = false;
        this.isTransmitting = false;
        this.transmissionInterval = null;
        
        // DMX Universe (513 bytes: start code + 512 channels)
        this.dmxUniverse = Buffer.alloc(513);
        this.dmxUniverse[0] = 0x00; // DMX start code
        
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
        
        this.dmxUniverse[channel] = value;
        this.emit('channelChanged', { channel, value });
    }

    /**
     * Set multiple channels at once
     * @param {Object} channels - Object with channel: value pairs
     */
    setChannels(channels) {
        Object.entries(channels).forEach(([channel, value]) => {
            this.setChannel(parseInt(channel), value);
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
     * Start continuous DMX transmission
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
        const intervalMs = Math.round(1000 / this.refreshRate);
        
        this.transmissionInterval = setInterval(() => {
            this.sendDmxPacket();
        }, intervalMs);
        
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
        
        if (this.transmissionInterval) {
            clearInterval(this.transmissionInterval);
            this.transmissionInterval = null;
        }
        
        // Send final blackout packet
        this.sendBlackoutPacket();
        
        this.log('🛑 DMX transmission stopped');
        this.emit('transmissionStopped');
    }

    /**
     * Send a single DMX packet
     */
    sendDmxPacket() {
        if (!this.dmxPort || !this.dmxPort.isOpen) {
            this.log('❌ DMX port not open');
            return;
        }
        
        const dmxPacket = Buffer.concat([
            Buffer.from([0x7E]),                    // Start of message
            Buffer.from([0x06]),                    // Label: SEND_DMX
            Buffer.from([this.dmxUniverse.length & 0xFF]),     // Length LSB
            Buffer.from([(this.dmxUniverse.length >> 8) & 0xFF]), // Length MSB
            this.dmxUniverse,                       // DMX data
            Buffer.from([0xE7])                     // End of message
        ]);
        
        this.dmxPort.write(dmxPacket);
        this.emit('packetSent', { size: dmxPacket.length });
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
