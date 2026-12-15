"""Persistence: `Store` protocol, `InMemoryStore` (tests) and `FirestoreStore` (production)."""

from app.store.base import ClaimOutcome, Doc, Store, claim_decision, summary_of
from app.store.memory import InMemoryStore

__all__ = ["ClaimOutcome", "Doc", "InMemoryStore", "Store", "claim_decision", "summary_of"]
