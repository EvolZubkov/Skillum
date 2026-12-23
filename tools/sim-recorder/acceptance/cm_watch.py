"""Log every change of the compositing manager while an acceptance run goes on.

The recorder picks the look of its windows by whether a compositing manager holds the
``_NET_WM_CM_S<n>`` selection, and asks again on every redraw. When the runs on a machine
disagree with the container, this shows whether the compositor came and went during the
run: one line per change, with the wall-clock time, so it can be laid beside the run's log.

Usage: ``python3 cm_watch.py [SECONDS]`` (120 by default).

Module: acceptance.cm_watch
"""

from __future__ import annotations

import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from skillum_recorder.backends import xlib as X  # noqa: E402
from skillum_recorder.backends.x11 import Connection  # noqa: E402

#: How often the selection owner is asked, in seconds.
POLL_S = 0.05


def stamp() -> str:
    """Return the wall-clock time with milliseconds."""
    now = time.time()
    return time.strftime("%H:%M:%S", time.localtime(now)) + ".%03d" % int((now % 1) * 1000)


def main(argv: list) -> int:
    seconds = float(argv[0]) if argv else 120.0
    conn = Connection()
    cm = conn.atom("_NET_WM_CM_S%d" % X.x11.XDefaultScreen(conn.dpy))
    last = None
    end = time.time() + seconds
    while time.time() < end:
        owner = X.x11.XGetSelectionOwner(conn.dpy, cm)
        state = "on" if owner else "off"
        if state != last:
            print("%s compositor %s (owner 0x%x)" % (stamp(), state, owner or 0), flush=True)
            last = state
        time.sleep(POLL_S)
    print("%s done" % stamp(), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
