# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

## The colours of the text, worked out by the compiler, one line at a time.
@tool
extends SyntaxHighlighter

const TINTS := {"com": "#7d7d7d", "str": "#93bf72", "num": "#d1b04c", "fun": "#6fb4d1", "typ": "#929de0", "mem": "#c4c4c4", "dec": "#d58a72", "ctl": "#c98bd2", "": "#e0e0e0"}

var ask: Callable
var _known := {}


func forget() -> void:
	_known.clear()
	clear_highlighting_cache()


func tint(kind: String) -> Color:
	return Color(TINTS[kind])


func _get_line_syntax_highlighting(line: int) -> Dictionary:
	var text := get_text_edit().get_line(line)
	if text.strip_edges().is_empty():
		return {}
	if not _known.has(text):
		var got: Dictionary = ask.call({"do": "tint", "text": text})
		if not got.has("tint"):
			return {0: {"color": tint("")}}
		var out := {}
		for piece: Array in got.tint:
			out[int(piece[0])] = {"color": tint(piece[1])}
		if _known.size() > 5000:
			_known.clear()
		_known[text] = out
	return _known[text]
