"""Experiment auto-discovery.

Scans the experiments package at import time and collects all ExperimentPlugin
subclasses. Each module is imported inside a try/except so a broken experiment
file never prevents the others from loading.

Adding an experiment: drop a .py file in this directory, restart the Pi agent.
"""

import importlib
import logging
import pkgutil

from pi_agent.experiments.base import ExperimentPlugin

logger = logging.getLogger(__name__)

_registry: dict[str, type[ExperimentPlugin]] = {}


def _discover():
    for _finder, module_name, _is_pkg in pkgutil.iter_modules(__path__):
        if module_name == "base":
            continue
        try:
            module = importlib.import_module(f"{__name__}.{module_name}")
            for attr in vars(module).values():
                if (
                    isinstance(attr, type)
                    and issubclass(attr, ExperimentPlugin)
                    and attr is not ExperimentPlugin
                ):
                    _registry[attr.name] = attr
                    logger.info("Loaded experiment: %s", attr.name)
        except Exception as exc:
            logger.warning("Failed to load experiment module '%s': %s", module_name, exc)


_discover()


def get_registry() -> dict[str, type[ExperimentPlugin]]:
    """Return a snapshot of the discovered experiment registry."""
    return dict(_registry)
