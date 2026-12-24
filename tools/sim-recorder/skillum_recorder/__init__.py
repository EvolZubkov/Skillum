"""Recorder of a walkthrough for the "Scenario in an information system" question type.

The recorder runs on the author's machine, captures lossless frames of a target window,
logs clicks, control keys and scrolling, and packs everything into ``<name>.recording.zip``
that the scenario editor imports. Specification: ``docs/specs/sim-scenario/recorder.md``.

The package is split into a platform-free core (PNG encoder, frame selection, key
classification, journal, bundle, UI state machine) and thin platform layers under
``backends``. Only the Python 3.9 standard library is used.

Module: skillum_recorder
"""

__version__ = "0.1.0"

#: Bundle format identifier and version written into ``recording.json``.
FORMAT_ID = "skillum.sim-recording"
FORMAT_VERSION = 1
