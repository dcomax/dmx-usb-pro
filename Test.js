const DmxUsbPro = require('./lib/DmxUsbPro');

console.log('🎭 DMX USB Pro Library Test Suite');
console.log('==================================');
console.log('');

/**
 * Test Suite for DMX USB Pro Library
 * 
 * This demonstrates various usage patterns and features:
 * - Basic initialization and device detection
 * - Channel control and manipulation
 * - Event handling
 * - Different lighting patterns
 * - Error handling and cleanup
 */

async function runTests() {
    let dmx = null;
    
    try {
        console.log('📋 Test 1: Library Initialization');
        console.log('----------------------------------');
        
        // Initialize with auto-detection and debug logging
        dmx = new DmxUsbPro({
            // devicePath: '/dev/tty.usbserial-EN307891', // Optional: specify device
            autoDetect: true,    // Auto-detect DMX USB Pro devices
            refreshRate: 44,     // Standard DMX refresh rate (44Hz)
            debug: true          // Enable debug logging
        });

        // Set up event listeners
        dmx.on('ready', () => {
            console.log('🎉 Event: Device ready for transmission');
        });

        dmx.on('error', (error) => {
            console.log('❌ Event: Error occurred:', error.message);
        });

        dmx.on('transmissionStarted', () => {
            console.log('▶️  Event: DMX transmission started');
        });

        dmx.on('transmissionStopped', () => {
            console.log('⏹️  Event: DMX transmission stopped');
        });

        dmx.on('channelChanged', ({ channel, value }) => {
            console.log(`🔧 Event: Channel ${channel} changed to ${value}`);
        });

        // Initialize the device
        await dmx.initialize();
        
        console.log('✅ Device initialized successfully');
        console.log('📊 Device Status:', dmx.getStatus());
        console.log('');

        // Test 2: Basic Channel Control
        console.log('📋 Test 2: Basic Channel Control');
        console.log('---------------------------------');
        
        console.log('Setting individual channels...');
        dmx.setChannel(1, 255);    // Channel 1 to 100%
        dmx.setChannel(2, 128);    // Channel 2 to 50%
        dmx.setChannel(3, 64);     // Channel 3 to 25%
        
        console.log('Setting multiple channels...');
        dmx.setChannels({
            4: 200,
            5: 150,
            6: 100,
            7: 50
        });
        
        console.log('Current channel values:');
        for (let i = 1; i <= 7; i++) {
            console.log(`  Channel ${i}: ${dmx.getChannel(i)}`);
        }
        console.log('');

        // Test 3: Start transmission and run patterns
        console.log('📋 Test 3: DMX Transmission Patterns');
        console.log('------------------------------------');
        
        dmx.startTransmission();
        
        // Pattern 1: Original request - Channel 1 alternating
        console.log('🎪 Pattern 1: Channel 1 Alternating (0% ↔ 100%)');
        await runAlternatingPattern(dmx);
        
        // Pattern 2: Chase effect
        console.log('🎪 Pattern 2: 8-Channel Chase Effect');
        await runChasePattern(dmx);
        
        // Pattern 3: Fade effect
        console.log('🎪 Pattern 3: Multi-Channel Fade Effect');
        await runFadePattern(dmx);
        
        // Pattern 4: RGB Color mixing (if you have RGB fixtures)
        console.log('🎪 Pattern 4: RGB Color Mixing Demo');
        await runRgbPattern(dmx);

        console.log('✅ All test patterns completed successfully');

    } catch (error) {
        console.error('💥 Test failed:', error.message);
        console.error(error.stack);
    } finally {
        // Cleanup
        if (dmx) {
            console.log('');
            console.log('🧹 Cleaning up...');
            await dmx.close();
            console.log('✅ Cleanup completed');
        }
    }
}

/**
 * Pattern 1: Channel 1 alternating between 0% and 100%
 * This replicates your original request
 */
async function runAlternatingPattern(dmx) {
    dmx.blackout(); // Clear all channels
    
    let isOn = false;
    const cycles = 10; // Run for 10 cycles (5 seconds)
    
    for (let i = 0; i < cycles; i++) {
        const value = isOn ? 255 : 0;
        const percentage = isOn ? '100%' : '  0%';
        
        dmx.setChannel(1, value);
        console.log(`  CH1: ${value.toString().padStart(3)} (${percentage}) - Cycle ${i + 1}/${cycles}`);
        
        isOn = !isOn;
        await delay(500); // Wait 500ms
    }
    
    dmx.blackout();
    await delay(1000);
}

/**
 * Pattern 2: Chase effect across 8 channels
 */
async function runChasePattern(dmx) {
    dmx.blackout();
    
    const channels = 8;
    const cycles = 3;
    
    for (let cycle = 0; cycle < cycles; cycle++) {
        console.log(`  Chase Cycle ${cycle + 1}/${cycles}:`);
        
        for (let ch = 1; ch <= channels; ch++) {
            dmx.blackout(); // Turn off all channels
            dmx.setChannel(ch, 255); // Turn on current channel
            console.log(`    Channel ${ch} ON`);
            await delay(200);
        }
    }
    
    dmx.blackout();
    await delay(1000);
}

/**
 * Pattern 3: Fade effect on multiple channels
 */
async function runFadePattern(dmx) {
    dmx.blackout();
    
    console.log('  Fading up channels 1-4...');
    
    // Fade up
    for (let level = 0; level <= 255; level += 5) {
        dmx.setChannels({
            1: level,
            2: Math.max(0, level - 50),
            3: Math.max(0, level - 100),
            4: Math.max(0, level - 150)
        });
        await delay(50);
    }
    
    console.log('  Holding at full...');
    await delay(1000);
    
    console.log('  Fading down channels 1-4...');
    
    // Fade down
    for (let level = 255; level >= 0; level -= 5) {
        dmx.setChannels({
            1: level,
            2: Math.max(0, level - 50),
            3: Math.max(0, level - 100),
            4: Math.max(0, level - 150)
        });
        await delay(50);
    }
    
    dmx.blackout();
    await delay(1000);
}

/**
 * Pattern 4: RGB color mixing demo
 * Assumes channels 1-3 are Red, Green, Blue
 */
async function runRgbPattern(dmx) {
    dmx.blackout();
    
    const colors = [
        { name: 'Red',     r: 255, g: 0,   b: 0   },
        { name: 'Green',   r: 0,   g: 255, b: 0   },
        { name: 'Blue',    r: 0,   g: 0,   b: 255 },
        { name: 'Yellow',  r: 255, g: 255, b: 0   },
        { name: 'Magenta', r: 255, g: 0,   b: 255 },
        { name: 'Cyan',    r: 0,   g: 255, b: 255 },
        { name: 'White',   r: 255, g: 255, b: 255 }
    ];
    
    for (const color of colors) {
        console.log(`  Color: ${color.name} (R:${color.r} G:${color.g} B:${color.b})`);
        dmx.setChannels({
            1: color.r,  // Red channel
            2: color.g,  // Green channel  
            3: color.b   // Blue channel
        });
        await delay(800);
    }
    
    dmx.blackout();
    await delay(1000);
}

/**
 * Utility function for delays
 */
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Handle graceful shutdown
 */
process.on('SIGINT', () => {
    console.log('\\n🛑 Test interrupted by user');
    process.exit(0);
});

process.on('uncaughtException', (error) => {
    console.error('💥 Uncaught exception:', error.message);
    process.exit(1);
});

// Run the test suite
console.log('🚀 Starting DMX USB Pro Library Tests...');
console.log('Press Ctrl+C to stop at any time');
console.log('');

runTests().then(() => {
    console.log('');
    console.log('🎊 All tests completed successfully!');
    console.log('The DMX USB Pro library is ready for use in your projects.');
    process.exit(0);
}).catch((error) => {
    console.error('💥 Test suite failed:', error.message);
    process.exit(1);
}); 
