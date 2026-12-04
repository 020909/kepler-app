"""A stand-in for LeRobot 0.7.0 with only the names Kepler's driver wraps (tests only)."""
import os

__version__ = os.environ.get("FAKE_LEROBOT_VERSION", "0.7.0")
