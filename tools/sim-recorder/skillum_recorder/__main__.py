"""Entry point of ``python -m skillum_recorder`` and of ``recorder.pyz``.

Module: skillum_recorder.__main__
"""

import sys

from skillum_recorder.cli import main

if __name__ == "__main__":
    sys.exit(main())
