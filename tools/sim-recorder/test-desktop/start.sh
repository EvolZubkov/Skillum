#!/bin/sh
# Start a virtual X server and a Plasma X11 session on display :1.
export XDG_RUNTIME_DIR=/tmp/xdg-$(id -u); mkdir -p -m 700 "$XDG_RUNTIME_DIR"
Xvnc :1 -geometry 1600x1000 -depth 24 -SecurityTypes None -localhost=0 +extension RECORD +extension XTEST >/tmp/xvnc.log 2>&1 &
sleep 2
exec dbus-run-session startplasma-x11 >/tmp/plasma.log 2>&1
