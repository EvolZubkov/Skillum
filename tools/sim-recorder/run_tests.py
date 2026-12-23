"""Run the recorder's unit tests with the interpreter that runs this file.

Usage: ``python tools/sim-recorder/run_tests.py`` (``npm run sim:recorder:test``), or
``py -V:3.9 tools/sim-recorder/run_tests.py`` for the lowest supported Python.

Module: run_tests
"""

import os
import platform
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "tests")]

if __name__ == "__main__":
    print("Python %s" % platform.python_version())
    suite = unittest.defaultTestLoader.discover(os.path.join(HERE, "tests"), top_level_dir=os.path.join(HERE, "tests"))
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
