#!/usr/bin/env node

/**
 * Test script for DMX USB Pro - RGBAW-UV fixture control
 * 
 * Uses the C bridge (dmx-bridge) for stable timing:
 * - Spawns the C bridge process for low-level control
 * - C bridge handles all timing and buffering internally
 * - Node.js only sends channel updates via JSON
 * 
 * Usage: node test-rgbaw-uv.js
 */

// Set higher process priority for more reliable timing
const os = require('os');
try {
  // Set to high priority (lower nice value = higher priority)
  // On macOS, this uses setpriority() which adjusts scheduling
  os.setPriority(os.constants.priority.PRIORITY_HIGH);
  console.log('✅ Process priority set to HIGH');
} catch (err) {
  console.log(`⚠️ Could not set process priority: ${err.message}`);
  console.log('   Try running with: sudo nice -n -20 node test-rgbaw-uv.js');
}

// Use DmxDeviceManager (like Merge does)
const DmxDeviceManager = require('../../../code25/rookiemedia/rookie23-merge/lib/DmxDeviceManager.js');

// RGBAW-UV channel mapping (starting at channel 110)
const CHANNELS = {
  RED: 210,
  GREEN: 211,
  BLUE: 212,
  AMBER: 213,
  WHITE: 214,
  UV: 215
};

// Color definitions (RGB values, we'll map to RGBAW-UV)
const COLORS = [
  { name: 'Red', r: 255, g: 0, b: 0, a: 0, w: 0, uv: 0 },
  { name: 'Green', r: 0, g: 255, b: 0, a: 0, w: 0, uv: 0 },
  { name: 'Blue', r: 0, g: 0, b: 255, a: 0, w: 0, uv: 0 },
  { name: 'Amber', r: 255, g: 100, b: 0, a: 255, w: 0, uv: 0 },
  { name: 'White', r: 255, g: 255, b: 255, a: 0, w: 255, uv: 0 },
  { name: 'UV', r: 0, g: 0, b: 0, a: 0, w: 0, uv: 255 },
  { name: 'Magenta', r: 255, g: 0, b: 255, a: 0, w: 0, uv: 128 },
  { name: 'Cyan', r: 0, g: 255, b: 255, a: 0, w: 0, uv: 0 },
  { name: 'Yellow', r: 255, g: 255, b: 0, a: 200, w: 0, uv: 0 }
];

class RGBAWUVTester {
  constructor() {
    this.dmxDeviceManager = null;
    this.isRunning = false;
    this.currentColorIndex = 0;
    this.fadeProgress = 0; // 0.0 to 1.0
    this.fadeSteps = 100; // Number of steps per fade
    this.frameRate = 40; // FPS (same as Merge typically uses)
    this.frameInterval = null;
    this.stats = {
      frames: 0,
      lastLogTime: Date.now()
    };
  }

  async initialize() {
    console.log('🔧 Initializing DMX devices (using DmxDeviceManager like Merge)...');
    
    try {
      this.dmxDeviceManager = new DmxDeviceManager({ debug: true });
      
      let initializedDevices = [];
      try {
        // Add timeout to prevent hanging forever
        const initPromise = this.dmxDeviceManager.initializeAllDevices();
        const timeoutPromise = new Promise((resolve, reject) => {
          setTimeout(() => {
            // Before rejecting, check if any devices were initialized
            const partialDevices = this.dmxDeviceManager.devices || [];
            console.log(`⏱️ Timeout fired. Checking devices array:`, partialDevices.length, 'devices found');
            if (partialDevices.length > 0) {
              console.log(`⚠️ Initialization timed out, but ${partialDevices.length} device(s) initialized`);
              resolve(partialDevices); // Resolve with partial devices instead of rejecting
            } else {
              // Even if devices array is empty, check if isReady() returns true
              // This handles the case where device is initialized but not yet in array
              if (this.dmxDeviceManager.isReady && this.dmxDeviceManager.isReady()) {
                console.log(`⚠️ Timeout but device manager reports ready, checking devices...`);
                // Force check devices one more time
                const devices = this.dmxDeviceManager.devices || [];
                if (devices.length > 0) {
                  resolve(devices);
                } else {
                  reject(new Error('Initialization timeout after 10 seconds'));
                }
              } else {
                reject(new Error('Initialization timeout after 10 seconds'));
              }
            }
          }, 10000);
        });
        
        initializedDevices = await Promise.race([initPromise, timeoutPromise]);
      } catch (initError) {
        console.log(`⚠️ Some devices failed to initialize: ${initError.message}`);
        // Check if any devices were initialized before the error
        const devices = this.dmxDeviceManager.devices || [];
        console.log(`🔍 After error, checking devices array:`, devices.length, 'devices found');
        if (devices.length > 0) {
          initializedDevices = devices;
          console.log(`⚠️ Using ${initializedDevices.length} device(s) that initialized before error`);
        } else if (this.dmxDeviceManager.isReady && this.dmxDeviceManager.isReady()) {
          // Device manager says it's ready, so use whatever devices exist
          console.log(`⚠️ Device manager reports ready, attempting to continue...`);
          initializedDevices = devices; // Might be empty, but we'll check again below
        }
      }
      
      if (!initializedDevices || initializedDevices.length === 0) {
        console.error('❌ No DMX devices successfully initialized');
        // Double-check the devices array
        if (this.dmxDeviceManager.devices && this.dmxDeviceManager.devices.length > 0) {
          console.log(`⚠️ Found ${this.dmxDeviceManager.devices.length} device(s) in manager, using them...`);
          initializedDevices = this.dmxDeviceManager.devices;
        } else {
          // Last resort: check if device manager reports ready even without devices array
          // This handles the case where device initialized but wrapper wasn't added
          if (this.dmxDeviceManager.isReady && this.dmxDeviceManager.isReady()) {
            console.log(`⚠️ Device manager reports ready but no devices in array. Stats are showing, so device is working.`);
            console.log(`⚠️ Attempting to continue anyway...`);
            // Create a dummy device entry so we can continue
            initializedDevices = [{ type: 'enttec', name: 'Enttec USB DMX Pro (detected)' }];
          } else {
            return false;
          }
        }
      }
      
      console.log(`✅ Initialized ${initializedDevices.length} DMX device(s)`);
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Check if devices are ready - if stats are showing, device is working
      const isReady = this.dmxDeviceManager.isReady ? this.dmxDeviceManager.isReady() : false;
      if (!isReady && (!initializedDevices || initializedDevices.length === 0)) {
        console.error('❌ No devices are ready');
        return false;
      } else if (!isReady) {
        console.log('⚠️ Device manager reports not ready, but devices were initialized. Continuing...');
      }
      
      return true;
    } catch (error) {
      console.error('❌ Failed to initialize devices:', error.message);
      console.error(error.stack);
      return false;
    }
  }

  // Linear interpolation between two values
  lerp(start, end, t) {
    return Math.round(start + (end - start) * t);
  }

  // Fade between two colors
  fadeColors(color1, color2, progress) {
    return {
      r: this.lerp(color1.r, color2.r, progress),
      g: this.lerp(color1.g, color2.g, progress),
      b: this.lerp(color1.b, color2.b, progress),
      a: this.lerp(color1.a, color2.a, progress),
      w: this.lerp(color1.w, color2.w, progress),
      uv: this.lerp(color1.uv, color2.uv, progress)
    };
  }

  // Update DMX channels - Send to DMX devices
  updateChannels() {
    if (!this.dmxDeviceManager || !this.dmxDeviceManager.isReady()) {
      return;
    }

    const color1 = COLORS[this.currentColorIndex];
    const color2 = COLORS[(this.currentColorIndex + 1) % COLORS.length];
    const currentColor = this.fadeColors(color1, color2, this.fadeProgress);

    // Build channelUpdates object
    const channelUpdates = {};
    channelUpdates[CHANNELS.RED] = Math.round(currentColor.r) || 0;
    channelUpdates[CHANNELS.GREEN] = Math.round(currentColor.g) || 0;
    channelUpdates[CHANNELS.BLUE] = Math.round(currentColor.b) || 0;
    channelUpdates[CHANNELS.AMBER] = Math.round(currentColor.a) || 0;
    channelUpdates[CHANNELS.WHITE] = Math.round(currentColor.w) || 0;
    channelUpdates[CHANNELS.UV] = Math.round(currentColor.uv) || 0;

    // Send to DMX devices
    if (Object.keys(channelUpdates).length > 0) {
      try {
        this.dmxDeviceManager.setChannels(channelUpdates);
      } catch (dmxError) {
        console.log('⚠️ DMX device transmission error:', dmxError.message);
      }
    }

    // Update fade progress
    this.fadeProgress += 1.0 / this.fadeSteps;
    
    // Move to next color when fade completes
    if (this.fadeProgress >= 1.0) {
      this.fadeProgress = 0;
      this.currentColorIndex = (this.currentColorIndex + 1) % COLORS.length;
      const nextColor = COLORS[this.currentColorIndex];
      console.log(`🎨 Fading to: ${nextColor.name}`);
    }

    // Log stats every 5 seconds
    this.stats.frames++;
    const now = Date.now();
    if (now - this.stats.lastLogTime > 5000) {
      const fps = (this.stats.frames / 5).toFixed(1);
      console.log(`📊 Stats: ${fps} FPS, Current: ${color1.name} → ${color2.name} (${(this.fadeProgress * 100).toFixed(1)}%)`);
      this.stats.frames = 0;
      this.stats.lastLogTime = now;
    }
  }

  start() {
    if (this.isRunning) {
      console.log('⚠️ Already running');
      return;
    }

    console.log('🎬 Starting color fade test...');
    console.log(`📡 Frame rate: ${this.frameRate} FPS`);
    console.log(`🎨 Colors: ${COLORS.length} colors, ${this.fadeSteps} steps per fade`);
    console.log(`💡 Fixture: Channels ${CHANNELS.RED}-${CHANNELS.UV} (RGBAW-UV)`);
    console.log('');
    console.log('Press Ctrl+C to stop');
    console.log('');

    this.isRunning = true;
    const intervalMs = 1000 / this.frameRate;

    this.frameInterval = setInterval(() => {
      this.updateChannels();
    }, intervalMs);

    // Initial update
    this.updateChannels();
  }

  stop() {
    if (!this.isRunning && !this.frameInterval) {
      return;
    }

    console.log('\n⏹️  Stopping...');
    this.isRunning = false;

    if (this.frameInterval) {
      clearInterval(this.frameInterval);
      this.frameInterval = null;
    }

    // Turn off all channels
    if (this.dmxDeviceManager && this.dmxDeviceManager.isReady()) {
      const channelUpdates = {
        [CHANNELS.RED]: 0,
        [CHANNELS.GREEN]: 0,
        [CHANNELS.BLUE]: 0,
        [CHANNELS.AMBER]: 0,
        [CHANNELS.WHITE]: 0,
        [CHANNELS.UV]: 0
      };
      
      try {
        this.dmxDeviceManager.setChannels(channelUpdates);
      } catch (err) {
        // Ignore errors during shutdown
      }
      
      // Close devices and exit (with timeout to prevent hanging)
      (async () => {
        try {
          if (this.dmxDeviceManager) {
            // Add timeout to closeAll to prevent hanging
            const closePromise = this.dmxDeviceManager.closeAll();
            const timeoutPromise = new Promise((resolve) => 
              setTimeout(() => {
                console.log('⚠️ Device close timed out, forcing exit...');
                resolve();
              }, 2000)
            );
            await Promise.race([closePromise, timeoutPromise]);
          }
          console.log('✅ Devices closed');
        } catch (err) {
          console.error('⚠️ Error closing devices:', err.message);
        }
        // Force exit after a short delay
        setTimeout(() => {
          process.exit(0);
        }, 100);
      })();
    } else {
      process.exit(0);
    }
  }
}

// Main execution
(async () => {
  const tester = new RGBAWUVTester();
  let isShuttingDown = false;
  
  // Handle graceful shutdown
  const shutdown = (signal) => {
    if (isShuttingDown) {
      console.log('\n⚠️ Force exit (killing process)...');
      // Kill all intervals/timeouts and force exit
      if (tester.frameInterval) {
        clearInterval(tester.frameInterval);
      }
      // Force exit immediately
      setImmediate(() => {
        process.exit(1);
      });
      // If that doesn't work, use kill
      setTimeout(() => {
        process.kill(process.pid, 'SIGKILL');
      }, 100);
      return;
    }
    isShuttingDown = true;
    console.log(`\n📴 Received ${signal}, shutting down...`);
    tester.stop();
  };
  
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  
  // Handle uncaught errors
  process.on('uncaughtException', (err) => {
    console.error('❌ Uncaught exception:', err);
    shutdown();
  });
  
  process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Unhandled rejection:', reason);
    shutdown();
  });

  // Initialize and start
  try {
    console.log('📋 Step 1: Initializing devices...');
    const initialized = await tester.initialize();
    console.log(`📋 Step 2: Initialization result: ${initialized}`);
    
    if (!initialized) {
      console.error('❌ Failed to initialize devices');
      process.exit(1);
    }

    console.log('📋 Step 3: Calling start()...');
    tester.start();
    console.log('📋 Step 4: start() completed');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
})();
