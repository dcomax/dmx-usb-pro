/**
 * Simple Example: Channel 1 Alternating
 * 
 * This reproduces your original request:
 * - Channel 1 alternates between 100% (255) and 0% (0) every half second
 * - All other channels (2-512) remain at 0%
 * 
 * Usage: node examples/simple-alternating.js
 */

const DmxUsbPro = require('../lib/DmxUsbPro');

async function main() {
    console.log('🎯 Simple DMX Example: Channel 1 Alternating');
    console.log('===========================================');
    
    try {
        // Create and initialize DMX controller
        const dmx = new DmxUsbPro({
            autoDetect: true,
            debug: false  // Set to true for detailed logging
        });
        
        console.log('🔧 Initializing DMX device...');
        await dmx.initialize();
        
        console.log('✅ Device ready!');
        console.log('🎬 Starting Channel 1 alternating pattern...');
        console.log('   Channel 1: 0% ↔ 100% every 0.5 seconds');
        console.log('   Channels 2-512: All set to 0%');
        console.log('   Press Ctrl+C to stop');
        console.log('');
        
        // Start DMX transmission
        dmx.startTransmission();
        
        // Channel 1 alternating pattern
        let isOn = false;
        let cycle = 1;
        
        const intervalId = setInterval(() => {
            const value = isOn ? 255 : 0;
            const percentage = isOn ? '100%' : '  0%';
            
            dmx.setChannel(1, value);
            console.log(`📡 Cycle ${cycle.toString().padStart(3)}: Channel 1 = ${value.toString().padStart(3)} (${percentage})`);
            
            isOn = !isOn;
            cycle++;
        }, 500); // Every 500ms (half second)
        
        // Handle graceful shutdown
        process.on('SIGINT', async () => {
            console.log('\\n🛑 Stopping...');
            clearInterval(intervalId);
            await dmx.close();
            console.log('✅ Stopped cleanly');
            process.exit(0);
        });
        
    } catch (error) {
        console.error('❌ Error:', error.message);
        process.exit(1);
    }
}

// Run the example
main(); 
