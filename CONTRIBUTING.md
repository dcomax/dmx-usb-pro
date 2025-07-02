# Contributing to DMX USB Pro Library

Thank you for your interest in contributing to this project! 🎭

## 🚀 Getting Started

1. **Fork the repository** on GitHub
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/yourusername/dmx-usb-pro.git
   cd dmx-usb-pro
   ```
3. **Install dependencies**:
   ```bash
   npm install
   ```

## 🧪 Testing

Before submitting any changes, make sure to test thoroughly:

```bash
# Run the comprehensive test suite
npm test

# Run the simple example
npm run simple

# Run the demo
npm run demo
```

**Hardware Testing:** If possible, test with actual DMX USB Pro hardware. The library has been tested with:
- Intech DMX USB Pro
- Enttec DMX USB Pro
- FTDI-based DMX interfaces

## 🐛 Reporting Issues

When reporting issues, please include:

1. **Hardware details**: DMX device model and manufacturer
2. **Operating system**: Windows/macOS/Linux version
3. **Node.js version**: `node --version`
4. **Error messages**: Full error output
5. **Steps to reproduce**: Clear reproduction steps

## 💡 Feature Requests

We welcome feature requests! Please:

1. Check existing issues first
2. Describe the use case clearly
3. Explain why it would benefit the community
4. Consider submitting a PR if you can implement it

## 📝 Code Style

- Use **ES6+ features** where appropriate
- Follow **JSDoc** conventions for documentation
- Use **descriptive variable names**
- Add **comments** for complex logic
- Keep **functions focused** and single-purpose

## 🔧 Development Guidelines

### Library Structure
```
lib/
├── DmxUsbPro.js    # Main library class
└── index.js        # Export definitions

examples/           # Usage examples
Test.js            # Comprehensive test suite
```

### Adding New Features

1. **Update the main class** (`lib/DmxUsbPro.js`)
2. **Add JSDoc documentation**
3. **Update examples** if needed
4. **Add tests** to the test suite
5. **Update README.md** if needed

### Protocol Implementation

This library implements the **dual-baud Enttec protocol**:

- **9600 baud**: Control commands (GET_WIDGET_PARAMS, etc.)
- **250000 baud**: DMX data transmission

When adding protocol features:
1. Research the Enttec specification
2. Test with real hardware
3. Handle errors gracefully
4. Document the protocol details

## 📋 Pull Request Process

1. **Create a feature branch**: `git checkout -b feature/amazing-feature`
2. **Make your changes** with clear, focused commits
3. **Test thoroughly** on your target platform
4. **Update documentation** as needed
5. **Submit a pull request** with:
   - Clear description of changes
   - Test results
   - Hardware compatibility notes

## 🏷️ Commit Messages

Use clear, descriptive commit messages:

```
feat: add support for custom refresh rates
fix: handle device disconnection gracefully  
docs: update installation instructions
test: add RGB color mixing example
```

## 🎯 Areas for Contribution

We especially welcome contributions in:

- **Hardware compatibility** - Testing with new devices
- **Cross-platform support** - Windows/Linux improvements
- **Performance optimization** - Faster transmission rates
- **Error handling** - Better error recovery
- **Documentation** - More examples and guides
- **Testing** - Automated tests and CI

## 📞 Questions?

- Open an **issue** for bugs or feature requests
- Start a **discussion** for general questions
- Check **existing issues** before creating new ones

## 🙏 Thank You

Every contribution helps make lighting control more accessible to developers worldwide!

---

By contributing, you agree that your contributions will be licensed under the MIT License. 
