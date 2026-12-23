"""Platform layers of the recorder: capture, input and hotkeys for Windows and X11.

Every layer implements :class:`skillum_recorder.backends.base.Backend`. Stage R1 ships
only :mod:`skillum_recorder.backends.fake`, a scripted source used by tests and by the
terminal mode until the real layers arrive in stages R2 and R3.

Module: skillum_recorder.backends
"""
