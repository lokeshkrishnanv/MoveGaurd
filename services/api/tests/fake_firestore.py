"""In-memory stand-in for the parts of the google-cloud-firestore client that `FirestoreStore` uses, with read
accounting, so the store's query shapes (filters, orders, limits, cursors, counts, deletes) can be tested without
the emulator.

Semantics follow Firestore: documents missing a filtered or ordered field are excluded; results are ordered by the
explicit orders, then by any inequality-filtered field not ordered explicitly, then by document id in the last
direction; `start_after` takes a field dict or a snapshot; a query bills one read per returned document (at least
one), a count() aggregation one read per 1,000 matches (at least one), a document get one read.
"""

from __future__ import annotations

import copy
import functools
import math
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any

ASC, DESC = "ASCENDING", "DESCENDING"
_INEQUALITY = {">", ">=", "<", "<=", "!=", "not-in"}


class FakeSnapshot:
    def __init__(self, reference: FakeDocument, data: dict[str, Any] | None) -> None:
        self.reference = reference
        self.id = reference.id
        self._data = data

    @property
    def exists(self) -> bool:
        return self._data is not None

    def to_dict(self) -> dict[str, Any] | None:
        return copy.deepcopy(self._data)

    def get(self, field: str) -> Any:
        return _field(self._data or {}, field)


def _field(data: dict[str, Any], path: str) -> Any:
    value: Any = data
    for part in path.split("."):
        if not isinstance(value, dict) or part not in value:
            raise KeyError(path)
        value = value[part]
    return value


class FakeDocument:
    def __init__(self, db: FakeFirestore, path: str) -> None:
        self.db, self.path = db, path
        self.id = path.rsplit("/", 1)[-1]

    def get(self, transaction: Any = None) -> FakeSnapshot:
        self.db.reads += 1
        return FakeSnapshot(self, copy.deepcopy(self.db.docs.get(self.path)))

    def set(self, data: dict[str, Any], merge: bool = False) -> None:
        if merge and self.path in self.db.docs:
            self.db.docs[self.path].update(copy.deepcopy(data))
        else:
            self.db.docs[self.path] = copy.deepcopy(data)

    def create(self, data: dict[str, Any]) -> None:
        from google.api_core.exceptions import Conflict

        if self.path in self.db.docs:
            raise Conflict("Document already exists")
        self.db.docs[self.path] = copy.deepcopy(data)

    def update(self, fields: dict[str, Any]) -> None:
        from google.api_core.exceptions import NotFound
        from google.cloud.firestore import DELETE_FIELD

        doc = self.db.docs.get(self.path)
        if doc is None:
            raise NotFound("No document to update")
        for key, value in fields.items():
            if value is DELETE_FIELD:
                doc.pop(key, None)
            else:
                doc[key] = copy.deepcopy(value)

    def delete(self) -> None:
        self.db.docs.pop(self.path, None)

    def collection(self, name: str) -> FakeQuery:
        return FakeQuery(self.db, f"{self.path}/{name}")


class FakeQuery:
    """A collection reference is a query without constraints."""

    def __init__(
        self,
        db: FakeFirestore,
        collection: str,
        filters: tuple[Any, ...] = (),
        orders: tuple[tuple[str, str], ...] = (),
        limit_to: int | None = None,
        cursor: Any = None,
        projection: tuple[str, ...] | None = None,
    ) -> None:
        self.db, self.collection_path = db, collection
        self.filters, self.orders, self.limit_to = filters, orders, limit_to
        self.cursor, self.projection = cursor, projection

    def _with(self, **changes: Any) -> FakeQuery:
        values = {
            "filters": self.filters,
            "orders": self.orders,
            "limit_to": self.limit_to,
            "cursor": self.cursor,
            "projection": self.projection,
        }
        values.update(changes)
        return FakeQuery(self.db, self.collection_path, **values)

    def document(self, doc_id: str) -> FakeDocument:
        return FakeDocument(self.db, f"{self.collection_path}/{doc_id}")

    def where(self, *, filter: Any) -> FakeQuery:  # noqa: A002 - mirrors the Firestore API
        return self._with(filters=(*self.filters, filter))

    def order_by(self, field: str, direction: str = ASC) -> FakeQuery:
        return self._with(orders=(*self.orders, (field, direction)))

    def limit(self, count: int) -> FakeQuery:
        return self._with(limit_to=count)

    def start_after(self, cursor: Any) -> FakeQuery:
        return self._with(cursor=cursor)

    def select(self, fields: list[str]) -> FakeQuery:
        return self._with(projection=tuple(fields))

    def count(self, alias: str | None = None) -> FakeAggregation:
        return FakeAggregation(self)

    # ---- evaluation --------------------------------------------------------------------------------------
    def _effective_orders(self) -> list[tuple[str, str]]:
        orders = list(self.orders)
        ordered = {field for field, _ in orders}
        for f in self.filters:
            if f.op_string in _INEQUALITY and f.field_path not in ordered:
                orders.append((f.field_path, ASC))
                ordered.add(f.field_path)
        if "__name__" not in ordered:
            orders.append(("__name__", orders[-1][1] if orders else ASC))
        return orders

    def _matches(self, doc_id: str, data: dict[str, Any]) -> bool:
        for f in self.filters:
            try:
                value = _field(data, f.field_path)
            except KeyError:
                return False
            op, target = f.op_string, f.value
            ok = {
                "==": lambda v, t: v == t,
                "!=": lambda v, t: v != t,
                ">": lambda v, t: v is not None and v > t,
                ">=": lambda v, t: v is not None and v >= t,
                "<": lambda v, t: v is not None and v < t,
                "<=": lambda v, t: v is not None and v <= t,
                "in": lambda v, t: v in t,
            }[op](value, target)
            if not ok:
                return False
        for field, _ in self.orders:
            if field != "__name__":
                try:
                    _field(data, field)
                except KeyError:
                    return False
        return True

    def _key(self, doc_id: str, data: dict[str, Any], orders: list[tuple[str, str]]) -> list[Any]:
        return [doc_id if field == "__name__" else _field(data, field) for field, _ in orders]

    def _cursor_key(self, orders: list[tuple[str, str]]) -> list[Any]:
        if isinstance(self.cursor, FakeSnapshot):
            return self._key(self.cursor.id, self.cursor._data or {}, orders)
        values = []
        for field, _ in orders:
            if field not in self.cursor:
                break
            value = self.cursor[field]
            values.append(value.id if isinstance(value, FakeDocument) else value)
        return values

    def _results(self) -> list[tuple[str, dict[str, Any]]]:
        prefix = self.collection_path + "/"
        rows = [
            (path.rsplit("/", 1)[-1], data)
            for path, data in self.db.docs.items()
            if path.startswith(prefix) and "/" not in path[len(prefix) :]
        ]
        rows = [(doc_id, data) for doc_id, data in rows if self._matches(doc_id, data)]
        orders = self._effective_orders()

        def compare(a: list[Any], b: list[Any]) -> int:
            for (x, y), (_, direction) in zip(zip(a, b, strict=False), orders, strict=False):
                if x != y:
                    smaller = -1 if x < y else 1
                    return smaller if direction == ASC else -smaller
            return 0

        rows.sort(key=functools.cmp_to_key(lambda r, s: compare(self._key(*r, orders), self._key(*s, orders))))
        if self.cursor is not None:
            cursor = self._cursor_key(orders)
            rows = [r for r in rows if compare(self._key(*r, orders)[: len(cursor)], cursor) > 0]
        if self.limit_to is not None:
            rows = rows[: self.limit_to]
        return rows

    def stream(self, transaction: Any = None) -> Iterator[FakeSnapshot]:
        rows = self._results()
        self.db.reads += max(1, len(rows))
        self.db.queries.append(self)
        for doc_id, data in rows:
            shown = copy.deepcopy(data)
            if self.projection is not None:
                shown = {k: v for k, v in shown.items() if k in self.projection}
            yield FakeSnapshot(FakeDocument(self.db, f"{self.collection_path}/{doc_id}"), shown)

    def get(self) -> list[FakeSnapshot]:
        return list(self.stream())


class FakeAggregation:
    def __init__(self, query: FakeQuery) -> None:
        self.query = query

    def get(self, transaction: Any = None) -> list[list[SimpleNamespace]]:
        matches = len(self.query._with(limit_to=None)._results())
        self.query.db.reads += max(1, math.ceil(matches / 1000))
        self.query.db.queries.append(self.query)
        return [[SimpleNamespace(alias="n", value=matches)]]


class FakeBatch:
    def __init__(self) -> None:
        self.ops: list[tuple[str, FakeDocument, Any]] = []

    def create(self, ref: FakeDocument, data: dict[str, Any]) -> None:
        self.ops.append(("create", ref, data))

    def set(self, ref: FakeDocument, data: dict[str, Any], merge: bool = False) -> None:
        self.ops.append(("set_merge" if merge else "set", ref, data))

    def update(self, ref: FakeDocument, data: dict[str, Any]) -> None:
        self.ops.append(("update", ref, data))

    def delete(self, ref: FakeDocument) -> None:
        self.ops.append(("delete", ref, None))

    def commit(self) -> None:
        for op, ref, data in self.ops:
            if op == "create":
                ref.create(data)
            elif op in ("set", "set_merge"):
                ref.set(data, merge=op == "set_merge")
            elif op == "update":
                ref.update(data)
            else:
                ref.delete()
        self.ops = []


class FakeTransaction:
    def update(self, ref: FakeDocument, data: dict[str, Any]) -> None:
        ref.update(data)


class FakeFirestore:
    def __init__(self) -> None:
        self.docs: dict[str, dict[str, Any]] = {}
        self.reads = 0
        self.queries: list[FakeQuery] = []

    def collection(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)

    def batch(self) -> FakeBatch:
        return FakeBatch()

    def transaction(self) -> FakeTransaction:
        return FakeTransaction()

    def recursive_delete(self, reference: FakeDocument | FakeQuery) -> None:
        path = reference.path if isinstance(reference, FakeDocument) else reference.collection_path
        for key in [k for k in self.docs if k == path or k.startswith(path + "/")]:
            del self.docs[key]

    def paths(self, prefix: str) -> list[str]:
        return sorted(k for k in self.docs if k.startswith(prefix))
