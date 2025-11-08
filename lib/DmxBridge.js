/**
 * DMX Bridge Wrapper - Node.js interface to C bridge program
 * 
 * Spawns the C bridge program and communicates via stdin/stdout
 * Provides stable timing and buffering handled by the C program
 */

const { spawn } = require('child_process');
const path = require('path');
const EventEmitter = require('events');

class DmxBridge extends EventEmitter {
    constructor(options = {}) {
        super();
        
        this.devicePath = options.devicePath;
        this.refreshRate = options.refreshRate || 40; // Hz
        this.debug = options.debug || false;
        
        this.bridgeProcess = null;
        this.isInitialized = false;
        this.isTransmitting = false;
        
        // Path to the C bridge executable
        this.bridgePath = path.join(__dirname, '..', 'dmx-bridge');
    }
    
    /**
     * Initialize and start the bridge
     */
    async initialize() {
        if (!this.devicePath) {
            throw new Error('Device path required');
        }
        
        return new Promise((resolve, reject) => {
            // Spawn the C bridge process
            this.bridgeProcess = spawn(this.bridgePath, [
                this.devicePath,
                this.refreshRate.toString()
            ]);
            
            let ready = false;
            
            // Handle stdout (status messages)
            this.bridgeProcess.stdout.on('data', (data) => {
                const lines = data.toString().split('\n').filter(line => line.trim());
                for (const line of lines) {
                    try {
                        const response = JSON.parse(line);
                        if (response.status === 'ready') {
                            ready = true;
                            this.isInitialized = true;
                            this.log(`✅ Bridge ready at ${response.rate}Hz`);
                            resolve();
                        } else if (response.status === 'updated' || response.status === 'ok') {
                            // Channel update acknowledged
                            if (this.debug) {
                                this.log(`📤 Update acknowledged: ${response.status}`);
                            }
                        } else if (response.error) {
                            this.log(`❌ Bridge error: ${response.error}`);
                            this.emit('error', new Error(response.error));
                        }
                    } catch (err) {
                        // Not JSON, ignore
                    }
                }
            });
            
            // Handle stderr (log messages)
            this.bridgeProcess.stderr.on('data', (data) => {
                const message = data.toString().trim();
                if (message) {
                    this.log(`[Bridge] ${message}`);
                }
            });
            
            // Handle process errors
            this.bridgeProcess.on('error', (err) => {
                this.log(`❌ Failed to start bridge: ${err.message}`);
                reject(err);
            });
            
            this.bridgeProcess.on('exit', (code, signal) => {
                this.log(`Bridge process exited (code=${code}, signal=${signal})`);
                this.isInitialized = false;
                this.isTransmitting = false;
                this.emit('exit', { code, signal });
            });
            
            // Timeout if not ready within 2 seconds
            setTimeout(() => {
                if (!ready) {
                    reject(new Error('Bridge initialization timeout'));
                }
            }, 2000);
        });
    }
    
    /**
     * Set DMX channels
     * Sends JSON command to bridge via stdin
     */
    setChannels(channels) {
        if (!this.isInitialized || !this.bridgeProcess) {
            throw new Error('Bridge not initialized');
        }
        
        // Convert channels object to JSON
        const command = JSON.stringify({ channels });
        
        // Send command (bridge expects newline-terminated JSON)
        this.bridgeProcess.stdin.write(command + '\n');
        
        if (this.debug) {
            this.log(`📤 Sent channels: ${Object.keys(channels).length} channels`);
        }
    }
    
    /**
     * Start transmission (bridge starts automatically, this is for compatibility)
     */
    startTransmission() {
        if (!this.isInitialized) {
            throw new Error('Bridge not initialized');
        }
        this.isTransmitting = true;
        this.emit('transmissionStarted');
    }
    
    /**
     * Stop transmission and close bridge
     */
    async close() {
        if (this.bridgeProcess) {
            // Send blackout command
            this.setChannels({});
            
            // Close stdin to signal bridge to stop
            this.bridgeProcess.stdin.end();
            
            // Wait for process to exit
            return new Promise((resolve) => {
                if (this.bridgeProcess) {
                    this.bridgeProcess.on('exit', () => {
                        this.bridgeProcess = null;
                        this.isInitialized = false;
                        this.isTransmitting = false;
                        resolve();
                    });
                    
                    // Force kill if it doesn't exit within 1 second
                    setTimeout(() => {
                        if (this.bridgeProcess) {
                            this.bridgeProcess.kill();
                        }
                        resolve();
                    }, 1000);
                } else {
                    resolve();
                }
            });
        }
    }
    
    /**
     * Logging helper
     */
    log(message) {
        if (this.debug) {
            console.log(`[DmxBridge] ${message}`);
        }
    }
}

module.exports = DmxBridge;

