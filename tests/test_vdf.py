import pytest

from app import vdf


def test_parses_nested_blocks():
    text = '"config"\n{\n\t"bindings"\n\t{\n\t\t"SPACE"\t\t"+follow"\n\t}\n\t"count"\t\t"3"\n}\n'
    assert vdf.parse(text) == {"config": {"bindings": {"SPACE": "+follow"}, "count": "3"}}


def test_handles_comments_escapes_and_unquoted_tokens():
    text = '// comment\n"a" "line\\nbreak"\n"b"\n{\n\tkey value\n}\n'
    assert vdf.parse(text) == {"a": "line\nbreak", "b": {"key": "value"}}


def test_skips_conditional_tokens():
    text = '"a" "1" [$WIN32]\n"b" "2"\n'
    assert vdf.parse(text) == {"a": "1", "b": "2"}


def test_duplicate_keys_keep_last_value():
    assert vdf.parse('"a" "1"\n"a" "2"\n') == {"a": "2"}


def test_unclosed_quote_raises():
    with pytest.raises(vdf.VdfError):
        vdf.parse('"a" "unclosed')


def test_binary_garbage_raises_vdf_error():
    with pytest.raises(vdf.VdfError):
        vdf.parse_bytes(b'VBKV1/kE\x00HeroBuildConfig')


def test_parses_lone_backslash_value():
    """Игра пишет клавишу "\" без экранирования - такой файл тоже нужно читать."""
    text = '"KeyBindings"\n{\n\t"Keys"\n\t{\n\t\t"Console"\n\t\t{\n\t\t\t"Key"\t\t"\\"\n\t\t}\n\t}\n}\n'
    parsed = vdf.parse(text)
    assert parsed["KeyBindings"]["Keys"]["Console"]["Key"] == "\\"


def test_parses_engine_bindings_with_backslash_key():
    text = '"config"\n{\n\t"bindings"\n\t{\n\t\t"\\"\t\t"toggleconsole"\n\t}\n}\n'
    assert vdf.parse(text) == {"config": {"bindings": {"\\": "toggleconsole"}}}


def test_keeps_escaped_quote_in_value():
    text = '"a" "say \\"hi\\""\n'
    assert vdf.parse(text) == {"a": 'say "hi"'}
