"""Dataset registry (``datasets.yaml``) and the licence policy that the data loaders enforce."""

from moveguard_ml.registry.licence import (
    POLICY_VERSION,
    PURPOSES,
    DatasetDecision,
    LicenceCheckResult,
    LicenceError,
    LicenceOverride,
    check_experiment_config,
    check_permitted,
    require_permitted,
    write_licence_record,
)
from moveguard_ml.registry.loader import ObservedState, load_registry, observe_dataset, registry_file, registry_sha256
from moveguard_ml.registry.models import (
    Collection,
    DatasetEntry,
    DatasetRegistry,
    DatasetStatus,
    Permission,
    Purpose,
    UnknownDatasetError,
)

__all__ = [
    "POLICY_VERSION",
    "PURPOSES",
    "Collection",
    "DatasetDecision",
    "DatasetEntry",
    "DatasetRegistry",
    "DatasetStatus",
    "LicenceCheckResult",
    "LicenceError",
    "LicenceOverride",
    "ObservedState",
    "Permission",
    "Purpose",
    "UnknownDatasetError",
    "check_experiment_config",
    "check_permitted",
    "load_registry",
    "observe_dataset",
    "registry_file",
    "registry_sha256",
    "require_permitted",
    "write_licence_record",
]
