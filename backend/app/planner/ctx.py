from __future__ import annotations


class Ctx:
    def __init__(self, strategy: str) -> None:
        self.strategy = strategy
        self.errors: list[dict] = []
        self.warnings: list[str] = []

    @property
    def strict(self) -> bool:
        return self.strategy == "strict"

    def error(self, field: str, code: str, message: str) -> None:
        item = {"field": field, "code": code, "message": message}
        if item not in self.errors:
            self.errors.append(item)

    def warn(self, message: str) -> None:
        if message not in self.warnings:
            self.warnings.append(message)
