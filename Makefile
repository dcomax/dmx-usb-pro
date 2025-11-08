# Makefile for DMX Bridge C program

CC = gcc
CFLAGS = -Wall -Wextra -O2
LDFLAGS = -lusb-1.0

# macOS uses different library paths
UNAME_S := $(shell uname -s)
ifeq ($(UNAME_S),Darwin)
    # macOS - serial port functions are in standard library
    LDFLAGS = 
endif

TARGET = dmx-bridge
SOURCE = dmx-bridge.c

all: $(TARGET)

$(TARGET): $(SOURCE)
	$(CC) $(CFLAGS) -o $(TARGET) $(SOURCE) $(LDFLAGS)

clean:
	rm -f $(TARGET)

install: $(TARGET)
	cp $(TARGET) /usr/local/bin/

.PHONY: all clean install

