/**
 * DMX USB Pro Library
 * 
 * Professional Node.js library for controlling DMX USB Pro and compatible devices
 * 
 * @version 1.0.0
 * @author dmx-usb-pro contributors
 * @license MIT
 * @copyright 2024
 */

const DmxUsbPro = require('./DmxUsbPro');

module.exports = DmxUsbPro;
module.exports.DmxUsbPro = DmxUsbPro;

// For CommonJS compatibility
module.exports.default = DmxUsbPro; 
