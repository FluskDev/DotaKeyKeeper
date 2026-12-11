"""Минимальный парсер Valve KeyValues - только чтение."""

from __future__ import annotations

from typing import Any


class VdfError(ValueError):
    pass


def parse_bytes(data: bytes) -> dict[str, Any]:
    return parse(data.decode("utf-8", errors="replace"))


def parse(text: str) -> dict[str, Any]:
    try:
        return _parse(text, escape_quote=True)
    except VdfError as error:
        # Dota 2 пишет одиночный обратный слэш без экранирования ("\"),
        # и строка из-за него не закрывается. Читаем такие файлы вторым проходом.
        try:
            return _parse(text, escape_quote=False)
        except VdfError:
            raise error


def _parse(text: str, escape_quote: bool) -> dict[str, Any]:
    tokens = _tokenize(text, escape_quote)
    result, index = _parse_block(tokens, 0)
    if index != len(tokens):
        raise VdfError(f"Неожиданный токен: {tokens[index]!r}")
    return result


def _tokenize(text: str, escape_quote: bool = True) -> list[str]:
    tokens: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch.isspace():
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            end = text.find("\n", i)
            i = n if end == -1 else end + 1
        elif ch in "{}":
            tokens.append(ch)
            i += 1
        elif ch == '"':
            value, i = _read_quoted(text, i + 1, escape_quote)
            tokens.append(value)
        else:
            start = i
            while i < n and not text[i].isspace() and text[i] not in '{}"':
                i += 1
            token = text[start:i]
            # Условные суффиксы вида [$WIN32] не нужны для чтения значений.
            if not token.startswith("["):
                tokens.append(token)
    return tokens


def _read_quoted(text: str, i: int, escape_quote: bool = True) -> tuple[str, int]:
    chars: list[str] = []
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            nxt = text[i + 1]
            if not escape_quote and nxt == '"':
                # Обратный слэш перед кавычкой - обычный символ, не экранирование.
                chars.append("\\")
                i += 1
                continue
            chars.append({"n": "\n", "t": "\t", "r": "\r"}.get(nxt, nxt))
            i += 2
        elif ch == '"':
            return "".join(chars), i + 1
        else:
            chars.append(ch)
            i += 1
    raise VdfError("Незакрытая кавычка")


def _parse_block(tokens: list[str], i: int) -> tuple[dict[str, Any], int]:
    result: dict[str, Any] = {}
    while i < len(tokens):
        token = tokens[i]
        if token == "}":
            return result, i + 1
        if token == "{":
            raise VdfError("Блок без ключа")
        key = token
        i += 1
        if i >= len(tokens):
            raise VdfError(f"Ключ без значения: {key!r}")
        if tokens[i] == "{":
            value, i = _parse_block(tokens, i + 1)
        else:
            value = tokens[i]
            i += 1
        result[key] = value
    return result, i
