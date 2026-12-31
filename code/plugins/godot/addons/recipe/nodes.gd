# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

## The script as nodes, drawn with Godot's own means. What stands on a node comes from the compiler (viewOf); this file places the
## nodes, draws them, and turns clicks into edits. The next step goes down, what is inside goes right, so wires do not cross.
@tool
extends Control

signal edited(text: String)
signal chosen(line: int)
signal said(text: String, bad: bool)

## One node on the canvas. Positions are in canvas units; the camera turns them into pixels.
class Box:
	var n: Dictionary
	var pos: Vector2
	var size: Vector2
	var parent: Box
	var siblings: Array[Box] = []
	## [slot id, y of its row, the boxes inside]
	var slots := []
	var rows := []
	var note := Rect2()

const TYPES := {"num": "#9ac06c", "int": "#5ab5a5", "bool": "#d0675f", "text": "#c987ae", "vec": "#d1b04c", "actor": "#61a4d0", "enum": "#a28ccb", "none": "#8f8f8f"}
const UNREAL_TYPES := {"num": "#8fd46a", "int": "#45cdb6", "bool": "#ec5a58", "text": "#f07fc4", "vec": "#f3c44b", "actor": "#58aef5", "enum": "#b795f5", "none": "#9a9a9a"}
const KITCHEN := {"script": "#5d626c", "on": "#bc6f57", "fn": "#5665bf", "do": "#56a3c1", "method": "#56a3c1", "var": "#5ebf56", "assign": "#5ebf56", "if": "#bfa226", "match": "#bfa226", "loop": "#b257bc", "end": "#8d8d8d", "emit": "#d98a3a"}
const UNREAL := {"script": "#5d626c", "on": "#c4171c", "fn": "#8a4fd6", "do": "#1f7fd1", "method": "#1f7fd1", "var": "#45a045", "assign": "#45a045", "if": "#8d929c", "match": "#8d929c", "loop": "#8d929c", "end": "#6f6a62", "emit": "#e0761a"}
const HEAD := 27.0
const ROW := 25.0
const GAP := 34.0
const LANE := 16.0
const TOP := "+ variable, setting or event"

var ask: Callable
var text := ""
var unreal := false
var blueprint := false
## The text cannot be read right now, so these are the nodes from before.
var waiting := false

var _view := {}
var _script: Box
var _roots: Array[Box] = []
var _boxes := {}
var _wires := []
var _plus := []
var _groups := []
## What can be clicked: {rect, what, box, …}, the last one on top.
var _zones := []
var _folded := {}
var _sel: Array[String] = []
var _cam := Vector2(30, 24)
var _zoom := 1.0
var _hover := ""
var _drag := {}
var _drop := {}
var _field: LineEdit
var _field_done: Callable
var _popup := ItemList.new()
var _choices := []
## The menu for a new node, its line, its list, what it offers, and where the node goes.
var _menu: PanelContainer
var _menu_line: LineEdit
var _menu_list: ItemList
var _menu_goal: RichTextLabel
var _menu_at := {}
var _menu_from := ""
var _menu_pinned := {}
var _found := []
## Copied steps, as text.
static var _copied := ""
var _font: Font
var _bold: Font
var _mono: Font
var _unit := 1.0
var _pictures := {}
## The light on the outline of a node in the Unreal style, from top to bottom.
static var EDGE := _edge()


func _ready() -> void:
	clip_contents = true
	focus_mode = FOCUS_ALL
	_unit = EditorInterface.get_editor_scale()
	_zoom = _unit
	var theme := EditorInterface.get_editor_theme()
	_font = theme.get_font("main", "EditorFonts")
	_bold = theme.get_font("bold", "EditorFonts")
	_mono = theme.get_font("source", "EditorFonts")
	_popup.hide()
	_popup.z_index = 10
	_popup.focus_mode = FOCUS_NONE
	_popup.auto_height = true
	_popup.item_clicked.connect(func(i: int, _at: Vector2, _button: int) -> void: _take(i))
	add_child(_popup)


func clear() -> void:
	_close_field()
	_close_menu()
	_view = {}
	_script = null
	_roots.clear()
	_boxes.clear()
	_zones.clear()
	_wires.clear()
	_plus.clear()
	_groups.clear()
	queue_redraw()


## Another script: from the top, nothing chosen.
func start_fresh() -> void:
	_sel.clear()
	_folded.clear()
	_cam = Vector2(30, 24) * _unit
	_zoom = _unit
	clear()


func show_view(view: Dictionary) -> void:
	_view = view
	refresh()


func refresh() -> void:
	if _view.is_empty():
		return
	_arrange()
	_sel.assign(_sel.filter(func(id: String) -> bool: return _boxes.has(id)))
	queue_redraw()


# ---------------------------------------------------------------- measuring

func _wide(font: Font, what: String, size_: float) -> float:
	return font.get_string_size(what, HORIZONTAL_ALIGNMENT_LEFT, -1, int(size_)).x


## Long values are cut; clicking one shows it all.
func _value_text(v: Dictionary, box: Box) -> String:
	var s: String = v.text
	var most := 26 if box.n.kind == "script" else 64
	return s if s.length() <= most else s.left(most - 1) + "…"


func _steps(n: Dictionary) -> int:
	var out := 0
	for slot: Dictionary in n.slots:
		out += slot.items.size()
	return out


func _measure(box: Box) -> void:
	var n := box.n
	var wide := 9.0 + 14 + 8
	if n.has("target"):
		wide += _wide(_mono, _value_text(n.target, box), 12) + 22
	elif n.word:
		wide += _wide(_bold, n.word + " ", 13)
	wide += _wide(_bold, n.title, 13) + (0.0 if not n.has("sub") else _wide(_font, n.sub, 12) + 8) + 46
	var y := HEAD + 4
	var rows: Array = n.rows if not _folded.has(n.id) else [{"label": "%d steps folded" % _steps(n)}]
	for r: Dictionary in rows:
		if r.has("heading"):
			box.rows.append([r, y, 22.0])
			wide = maxf(wide, _wide(_bold, r.heading.text.get_slice("\n", 0), 11) + 24)
			y += 22
			continue
		var w := 10.0 if not unreal else 26.0 if r.has("pin") else 11.0
		if r.has("label"):
			w += _wide(_font, r.label, 12) + 8
		if r.has("name"):
			w += maxf(_wide(_font, r.name.text, 12), 74.0) + 8
		if r.has("rest"):
			w += _wide(_font, r.rest, 12) + 8
		for v: Dictionary in r.get("values", []):
			w += maxf(_wide(_mono, _value_text(v, box), 12) + 14, 34.0) + 7
		if r.has("flow"):
			w += _wide(_font, r.flow.label, 12) + 26
		elif r.has("gives"):
			w += _wide(_font, r.gives.name, 12) + (30 if unreal else 18)
		wide = maxf(wide, w + 8)
		box.rows.append([r, y, ROW])
		y += ROW
	if n.kind == "script":
		box.rows.append([{"top": true}, y, ROW + 2])
		wide = maxf(wide, _wide(_font, TOP, 12) + 40)
		y += ROW + 2
	if n.has("more") and not _folded.has(n.id):
		box.rows.append([{"more": n.more}, y, ROW])
		wide = maxf(wide, 150.0)
		y += ROW
	for p: Dictionary in n.problems:
		var lines := _wrap(p.text, maxf(wide, 260.0) - 20)
		wide = maxf(wide, 260.0)
		box.rows.append([{"problem": lines, "error": p.error}, y, lines.size() * 16.0 + 6])
		y += lines.size() * 16.0 + 6
	box.size = Vector2(maxf(wide, 140.0), y + 4 if box.rows else HEAD)


func _wrap(what: String, width: float) -> Array[String]:
	var out: Array[String] = [""]
	for word in what.split(" "):
		var line := out[-1] + ("" if out[-1].is_empty() else " ") + word
		if _wide(_font, line, 12) > width and out[-1]:
			out.append(word)
		else:
			out[-1] = line
	return out


func _make(n: Dictionary, parent: Box) -> Box:
	var box := Box.new()
	box.n = n
	box.parent = parent
	_boxes[n.id] = box
	_measure(box)
	if not _folded.has(n.id):
		for slot: Dictionary in n.slots:
			var inside: Array[Box] = []
			for item: Dictionary in slot.items:
				inside.append(_make(item, box))
			for b in inside:
				b.siblings = inside
			var y := HEAD / 2
			for r: Array in box.rows:
				if r[0].has("flow") and r[0].flow.slot == slot.id:
					y = r[1] + ROW / 2
			box.slots.append([slot.id, y, inside])
	return box


# ---------------------------------------------------------------- placing: next goes down, inside goes right

func _arrange() -> void:
	_boxes.clear()
	_wires.clear()
	_plus.clear()
	_groups.clear()
	_roots.clear()
	_script = _make(_view.script, null)
	_script.pos = Vector2.ZERO
	for n: Dictionary in _view.roots:
		_roots.append(_make(n, null))
	var x := _script.size.x + 80
	var y := 0.0
	for root in _roots:
		var group := _opens_group(root)
		if group:
			y += 40
		var bottom := _place(root, x, y)
		if group:
			_close_group(root, 1, x, y - 40, bottom + 12)
			bottom += 12
		y = bottom + 60
	if _roots.is_empty():
		x = 0
		y = _script.size.y + 36
	_plus.append({"at": {"end": true}, "pos": Vector2(x + 70, y), "label": "+ event or function"})


## A comment on more than one small step is a box around them.
func _opens_group(box: Box) -> bool:
	return box.n.has("comment") and not box.n.comment.has("trail") and (int(box.n.covers) > 1 or not box.slots.is_empty())


func _place(box: Box, x: float, y: float) -> float:
	if box.n.has("comment") and not _opens_group(box):
		var lines: PackedStringArray = box.n.comment.text.split("\n")
		var wide := 0.0
		for l in lines:
			wide = maxf(wide, _wide(_font, l, 12))
		box.note = Rect2(x, y, wide + 16, lines.size() * 16 + 6)
		y += box.note.size.y + 7
	box.pos = Vector2(x, y)
	var bottom := y + box.size.y
	var first := true
	for slot: Array in box.slots:
		var side := Vector2(x + box.size.x, y + slot[1])
		var from := side - Vector2(5 if unreal else 0, 0)
		var inside: Array[Box] = slot[2]
		var cx := side.x + 56
		var top := maxf(y, from.y - 30) if first else maxf(bottom + 26, from.y - 30)
		if inside.is_empty():
			var ty := from.y if first or top - from.y < 40 else top + 10
			_wires.append([from, Vector2(cx - 14, ty), false, box, box])
			_plus.append({"at": {"into": slot[0]}, "pos": Vector2(cx - 5, ty)})
			bottom = maxf(bottom, ty + 14)
		else:
			var end := _column(inside, cx, top)
			var to := Vector2(cx, inside[0].pos.y + HEAD / 2)
			_wires.append([from, to, false, box, inside[0]])
			_plus.append({"at": {"into": slot[0]}, "pos": (from + to) / 2})
			bottom = maxf(bottom, end)
		first = false
	return bottom


func _column(items: Array[Box], x: float, y: float) -> float:
	var ends := -1
	var opened := 0
	var top := 0.0
	for i in items.size():
		var box := items[i]
		if i:
			y += GAP
		if _opens_group(box):
			top = y
			y += 40
			opened = i
			ends = i + int(box.n.covers) - 1
		if i:
			var above := items[i - 1]
			var ny: float = y + (0.0 if not box.n.has("comment") or _opens_group(box) else box.n.comment.text.split("\n").size() * 16 + 13.0)
			_wires.append([Vector2(x + LANE, above.pos.y + above.size.y), Vector2(x + LANE, ny), true, above, box])
			_plus.append({"at": {"after": above.n.id}, "pos": Vector2(x + LANE, above.pos.y + above.size.y + 17)})
		y = _place(box, x, y)
		if i == items.size() - 1 and box.n.kind != "end":
			var low := box.pos.y + box.size.y
			_wires.append([Vector2(x + LANE, low), Vector2(x + LANE, low + 14), true, box, box])
			_plus.append({"at": {"after": box.n.id}, "pos": Vector2(x + LANE, low + 22)})
			y = maxf(y, low + 34)
		if i == ends:
			y = maxf(y, box.pos.y + box.size.y + (0 if i == items.size() - 1 else 28)) + 8
			_close_group(items[opened], ends - opened + 1, x, top, y)
	return y


func _close_group(first: Box, count: int, x: float, top: float, bottom: float) -> void:
	var right := x + _wide(_bold, first.n.comment.text, 13) + 50
	var all := first.siblings.slice(first.siblings.find(first), first.siblings.find(first) + count) if first.siblings else [first]
	for box: Box in all:
		right = maxf(right, _reach(box))
	_groups.append([Rect2(x - 14, top, right + 14 - (x - 14), bottom - top), first, all])


func _reach(box: Box) -> float:
	var right := maxf(box.pos.x + box.size.x, box.note.end.x)
	for slot: Array in box.slots:
		if slot[2].is_empty():
			right = maxf(right, box.pos.x + box.size.x + 64)
		for b: Box in slot[2]:
			right = maxf(right, _reach(b))
	return right


# ---------------------------------------------------------------- drawing

func _t(p: Vector2) -> Vector2:
	return p * _zoom + _cam


func _r(r: Rect2) -> Rect2:
	return Rect2(_t(r.position), r.size * _zoom)


func _text(font: Font, at: Vector2, what: String, size_: float, colour: Color) -> void:
	if _zoom * size_ < 4:
		return
	draw_string(font, _t(at), what, HORIZONTAL_ALIGNMENT_LEFT, -1, maxi(1, roundi(size_ * _zoom)), colour)


func _plate(r: Rect2, colour: Color, round_: float, edge := Color.TRANSPARENT, line := 1.0, corners := 15) -> void:
	var s := StyleBoxFlat.new()
	s.bg_color = colour
	var k := int(round_ * _zoom)
	s.corner_radius_top_left = k if corners & 1 else 0
	s.corner_radius_top_right = k if corners & 2 else 0
	s.corner_radius_bottom_left = k if corners & 4 else 0
	s.corner_radius_bottom_right = k if corners & 8 else 0
	if edge.a > 0:
		s.border_color = edge
		s.set_border_width_all(maxi(1, roundi(line * _zoom)))
	draw_style_box(s, _r(r))


static func _edge() -> Gradient:
	var g := Gradient.new()
	g.offsets = [0.0, 0.14, 0.46, 0.82, 1.0]
	g.colors = [Color("#8f949e"), Color("#4a4e56"), Color("#24262a"), Color("#141517"), Color("#33363c")]
	return g


func _type(name: String) -> Color:
	return Color((UNREAL_TYPES if unreal else TYPES)[name])


func _colour_of(kind: String) -> Color:
	return Color((UNREAL if unreal else KITCHEN)[kind])


func _draw() -> void:
	_zones.clear()
	draw_rect(Rect2(Vector2.ZERO, size), Color("#121314") if unreal else Color("#1d1d1d"))
	if unreal:
		_draw_dots()
	else:
		_draw_grid()
	if not _script:
		return
	for i in range(_groups.size() - 1, -1, -1):
		_draw_group(_groups[i])
	for w: Array in _wires:
		_draw_wire(w)
	for p: Dictionary in _plus:
		_draw_plus(p)
	_draw_box(_script)
	for id: String in _boxes:
		if _boxes[id] != _script:
			_draw_box(_boxes[id])
	_draw_values()
	if _drag.has("frame"):
		var hot := Color("#ff8a3d") if unreal else Color("#ededed")
		draw_rect(_drag.frame, Color(hot, 0.14))
		draw_rect(_drag.frame, hot, false, 1)
	if _drag.has("pulled"):
		var a := _t(_drag.start)
		var b: Vector2 = _drag.pulled
		var k := minf(60 * _unit, absf(b.x - a.x) / 2 + absf(b.y - a.y) / 9)
		draw_polyline(_curve(a, a + Vector2(k, 0), b - Vector2(k, 0), b), _drag.get("colour", Color("#f1eee6")), 2.4 * _unit, true)
		if _drag.has("goal"):
			draw_rect(_r(_drag.goal), Color("#ff8a3d") if unreal else Color("#ededed"), false, 2 * _unit)
	if _menu:
		var goal := _plus_for(_target(), true)
		if goal:
			var a := _t(goal.pos)
			var b := Vector2(clampf(a.x, _menu.position.x, _menu.position.x + _menu.size.x), clampf(a.y, _menu.position.y, _menu.position.y + _menu.size.y))
			draw_dashed_line(a, b, Color("#ff8a3d") if unreal else Color("#ededed"), 2 * _unit, 6 * _unit)
	if waiting:
		draw_string(_font, Vector2(12, size.y - 12) * 1.0, "The nodes wait until the text can be read.", HORIZONTAL_ALIGNMENT_LEFT, -1, int(12 * _unit), Color("#f0a29c"))


func _draw_grid() -> void:
	var step := 24.0 * _zoom
	while step < 14:
		step *= 2
	var at := fposmod(_cam.x, step)
	while at < size.x:
		draw_line(Vector2(at, 0), Vector2(at, size.y), Color(1, 1, 1, 0.028))
		at += step
	at = fposmod(_cam.y, step)
	while at < size.y:
		draw_line(Vector2(0, at), Vector2(size.x, at), Color(1, 1, 1, 0.028))
		at += step


## Small dots, and a brighter one at every fifth.
func _draw_dots() -> void:
	var step := 24.0 * _zoom
	var every := 5
	while step < 15:
		step *= 2
	var first := Vector2i((-_cam / step).ceil())
	for i in int(size.x / step) + 1:
		for j in int(size.y / step) + 1:
			var strong := posmod(first.x + i, every) == 0 and posmod(first.y + j, every) == 0
			var k := 2.0 if strong else 1.4
			draw_rect(Rect2(_cam + Vector2(first + Vector2i(i, j)) * step - Vector2(k, k) / 2, Vector2(k, k)), Color(1, 1, 1, 0.3 if strong else 0.17))


func _draw_group(g: Array) -> void:
	var r: Rect2 = g[0]
	var bar := Rect2(r.position, Vector2(r.size.x, 27))
	if unreal:
		_plate(r, Color(1, 1, 1, 0.055), 8, Color(1, 1, 1, 0.18))
		_plate(bar, Color(1, 1, 1, 0.11), 8, Color.TRANSPARENT, 1, 3)
		_plate(Rect2(bar.position, Vector2(bar.size.x, 13.5)), Color(1, 1, 1, 0.09), 8, Color.TRANSPARENT, 1, 3)
	else:
		_plate(r, Color(1, 1, 1, 0.045), 5, Color("#4a4a4a"))
		_plate(bar, Color("#454545"), 5, Color.TRANSPARENT, 1, 3)
	_text(_bold, bar.position + Vector2(14, 18), g[1].n.comment.text.replace("\n", "  "), 13, Color("#f0f0f0"))
	_zones.append({"rect": bar, "what": "group", "box": g[1], "all": g[2]})


func _draw_wire(w: Array) -> void:
	var a := _t(w[0])
	var b := _t(w[1])
	var points := PackedVector2Array([a, b])
	if not w[2]:
		var k := minf(60 * _zoom, absf(b.x - a.x) / 2 + absf(b.y - a.y) / 9)
		points = _curve(a, a + Vector2(k, 0), b - Vector2(k, 0), b)
	var from := Color("#f1eee6") if unreal else _colour_of(w[3].n.kind)
	draw_polyline(points, Color(from, 0.13) if unreal else Color("#111111"), (8.0 if unreal else 4.5) * _zoom, true)
	draw_polyline(points, from, (2.6 if unreal else 2.0) * _zoom, true)


func _curve(a: Vector2, b: Vector2, c: Vector2, d: Vector2) -> PackedVector2Array:
	var out := PackedVector2Array()
	for i in 17:
		out.append(a.bezier_interpolate(b, c, d, i / 16.0))
	return out


func _draw_plus(p: Dictionary) -> void:
	var on: bool = _drop == p or (_menu and _target() == p.at) or (_hover == "plus" and _drag.get("plus") == p)
	if p.has("label"):
		var r := Rect2(p.pos + Vector2(-70, -12), Vector2(140, 24))
		_plate(r, Color("#3d3d3d"), 12, Color("#151515"))
		_text(_font, r.position + Vector2(12, 16.5), p.label, 12, Color("#bdbdbd"))
		_zones.append({"rect": r, "what": "plus", "plus": p})
		return
	var c := Color("#111111") if on else Color("#bdbdbd")
	if unreal:
		draw_circle(_t(p.pos), (9.5 if on else 8.0) * _zoom, Color("#ff8a3d") if on else Color("#1f2125"), true, -1, true)
		if not on:
			draw_circle(_t(p.pos), 8.0 * _zoom, Color("#4c4f56"), false, maxf(1, 1.3 * _zoom), true)
			c = Color("#8d8f94")
	else:
		draw_circle(_t(p.pos), 7.5 * _zoom, Color("#151515"), true, -1, true)
		draw_circle(_t(p.pos), (8.5 if on else 6.5) * _zoom, Color("#ededed") if on else Color("#3d3d3d"), true, -1, true)
	draw_line(_t(p.pos - Vector2(3, 0)), _t(p.pos + Vector2(3, 0)), c, maxf(1, 1.2 * _zoom))
	draw_line(_t(p.pos - Vector2(0, 3)), _t(p.pos + Vector2(0, 3)), c, maxf(1, 1.2 * _zoom))
	_zones.append({"rect": Rect2(p.pos - Vector2(10, 10), Vector2(20, 20)), "what": "plus", "plus": p})


func _draw_box(box: Box) -> void:
	var r := Rect2(box.pos, box.size)
	if not Rect2(Vector2.ZERO, size).intersects(_r(r).merge(_r(box.note) if box.note.has_area() else _r(r))):
		return
	var n := box.n
	var bad: bool = n.problems.any(func(p: Dictionary) -> bool: return p.error)
	var colour := _type(n.colour) if n.has("colour") and unreal else _colour_of(n.kind)
	var head := Rect2(r.position + Vector2(1, 1), Vector2(r.size.x - 2, HEAD - 1))
	if unreal:
		_draw_glass(r, colour, bad, n.id in _sel, box.rows.is_empty())
	else:
		var edge := Color("#e0605a") if bad else Color("#ededed") if n.id in _sel else Color("#151515")
		_plate(Rect2(r.position + Vector2(0, 3), r.size), Color(0, 0, 0, 0.35), 6)
		_plate(r, Color("#303030"), 5, edge, 2 if bad or n.id in _sel else 1)
		_plate(head, colour.lerp(Color("#2b2b2b"), 0.54), 4, Color.TRANSPARENT, 1, 3 if box.rows else 15)
	_zones.append({"rect": r, "what": "node", "box": box})
	_zones.append({"rect": head, "what": "head", "box": box})
	_draw_sign(n.kind, head.position + Vector2(8, HEAD / 2 - 7.5))
	var x := r.position.x + 30
	var base := r.position.y + 18
	if n.has("target"):
		x = _draw_value(n.target, x, r.position.y + 4.5, box, 18) + 6
	elif n.word:
		_text(_bold, Vector2(x, base), n.word, 13, Color("#f0d28e"))
		x += _wide(_bold, n.word + " ", 13)
	_text(_bold, Vector2(x, base), n.title, 13, Color("#f0f0f0"))
	x += _wide(_bold, n.title, 13) + 8
	if n.has("sub"):
		_text(_font, Vector2(x, base), n.sub, 12, Color(1, 1, 1, 0.8))
	if n.kind != "script" and (_hover == n.id or n.id in _sel):
		_text(_bold, Vector2(r.end.x - 16, base), "×", 14, Color.WHITE)
		_zones.append({"rect": Rect2(r.end.x - 20, r.position.y, 20, HEAD), "what": "delete", "box": box})
	if _steps(n) and n.kind != "script":
		_text(_font, Vector2(r.end.x - 34, base), "▸" if _folded.has(n.id) else "▾", 13, Color(1, 1, 1, 0.7))
		_zones.append({"rect": Rect2(r.end.x - 38, r.position.y, 18, HEAD), "what": "fold", "box": box})
	for row: Array in box.rows:
		_draw_row(row[0], r.position.y + row[1], row[2], box)
	if box.note.has_area():
		_plate(box.note, Color("#d5d3cb") if unreal else Color("#545454"), 4, Color("#151515"))
		var y := box.note.position.y + 15
		for l: String in n.comment.text.split("\n"):
			_text(_font, Vector2(box.note.position.x + 8, y), l, 12, Color("#1a1a1a") if unreal else Color("#f0f0f0"))
			y += 16
		_zones.append({"rect": box.note, "what": "note", "box": box})


## The Unreal style: a dark body, and a header whose colour comes in from the left and fades out, under a pane of glass that
## catches light along its top edge. An outline that is bright at the top and dark further down holds it together.
func _draw_glass(r: Rect2, colour: Color, bad: bool, chosen: bool, solo: bool) -> void:
	var mark := Color("#f0564f") if bad else Color("#ff8a3d")
	var back := StyleBoxFlat.new()
	back.bg_color = Color.BLACK
	back.set_corner_radius_all(int(8 * _zoom))
	back.shadow_color = Color(mark, 0.28) if bad or chosen else Color(0, 0, 0, 0.55)
	back.shadow_size = int((12 if bad or chosen else 9) * _zoom)
	back.shadow_offset = Vector2.ZERO if bad or chosen else Vector2(0, 4) * _zoom
	draw_style_box(back, _r(r).grow(1))
	var shape := _rounded(_r(r), 8 * _zoom)
	var uv := PackedVector2Array()
	for p in shape:
		uv.append((p - _t(r.position)) / (r.size * _zoom))
	draw_colored_polygon(shape, Color.WHITE, uv, _body_picture())
	var head := Rect2(r.position, Vector2(r.size.x, r.size.y if solo else HEAD))
	shape = _rounded(_r(head), 8 * _zoom, solo)
	uv.clear()
	for p in shape:
		uv.append((p - _t(head.position)) / (head.size * _zoom))
	draw_colored_polygon(shape, Color.WHITE, uv, _head_picture(colour))
	if not solo:
		draw_line(_t(Vector2(r.position.x, head.end.y)), _t(head.end), Color.BLACK, maxf(1, _zoom))
		draw_line(_t(Vector2(r.position.x, head.end.y + 1)), _t(head.end + Vector2(0, 1)), Color(1, 1, 1, 0.05), maxf(1, _zoom))
	shape = _rounded(_r(r), 8 * _zoom)
	shape.append(shape[0])
	if bad or chosen:
		draw_polyline(shape, mark, maxf(1.5, 2.4 * _zoom), true)
		return
	var light := PackedColorArray()
	for p in shape:
		light.append(EDGE.sample((p.y - _t(r.position).y) / (r.size.y * _zoom)))
	draw_polyline_colors(shape, light, maxf(1, 1.4 * _zoom), true)


## The outline of a rounded plate, with points down the sides so that the light on it can fade.
func _rounded(r: Rect2, k: float, all := true) -> PackedVector2Array:
	k = minf(k, minf(r.size.x, r.size.y) / 2)
	var out := PackedVector2Array()
	for corner: Array in [[Vector2(r.end.x - k, r.position.y + k), -90, true], [Vector2(r.end.x - k, r.end.y - k), 0, all], [Vector2(r.position.x + k, r.end.y - k), 90, all], [Vector2(r.position.x + k, r.position.y + k), 180, true]]:
		if not corner[2]:
			out.append(r.end if corner[1] == 0 else Vector2(r.position.x, r.end.y))
			continue
		for i in 7:
			out.append(corner[0] + Vector2.from_angle(deg_to_rad(corner[1] + i * 15)) * k)
		if corner[1] in [-90, 90]:
			for i in [0.2, 0.4, 0.6, 0.8]:
				var y := lerpf(r.position.y + k, r.end.y - k, i if corner[1] == -90 else 1 - i)
				out.append(Vector2(r.end.x if corner[1] == -90 else r.position.x, y))
	return out


func _body_picture() -> Texture2D:
	if not _pictures.has("body"):
		var g := Gradient.new()
		g.offsets = [0.0, 0.6, 1.0]
		g.colors = [Color("#1b1d20"), Color("#0f1011"), Color("#0b0c0d")]
		var t := GradientTexture2D.new()
		t.gradient = g
		t.width = 4
		t.height = 128
		t.fill_to = Vector2(0, 1)
		_pictures.body = t
	return _pictures.body


func _head_picture(colour: Color) -> Texture2D:
	var key := colour.to_html()
	if not _pictures.has(key):
		var deep := Color("#05070a").lerp(colour, 0.74)
		var bare := Color("#141619")
		var image := Image.create(256, 32, false, Image.FORMAT_RGB8)
		for y in 32:
			var v := y / 31.0
			for x in 256:
				# How far from the top left corner, and how much of the colour is left there.
				var far := Vector2(x / 255.0 / 1.2, v / 3.0).length()
				var much := remap(far, 0, 0.34, 1, 0.72) if far < 0.34 else remap(far, 0.34, 0.7, 0.72, 0.2) if far < 0.7 else maxf(0, remap(far, 0.7, 1, 0.2, 0))
				var c := bare.lerp(deep, much)
				if y == 0:
					c = c.lerp(Color.WHITE, 0.32)
				elif v < 0.5:
					c = c.lerp(Color.WHITE, remap(v, 0, 0.5, 0.18, 0.04))
				else:
					c = c.lerp(Color.BLACK, remap(v, 0.5, 1, 0, 0.24))
				image.set_pixel(x, y, c)
		_pictures[key] = ImageTexture.create_from_image(image)
	return _pictures[key]


func _draw_row(r: Dictionary, y: float, tall: float, box: Box) -> void:
	var left := box.pos.x
	var right := box.pos.x + box.size.x
	var base := y + 16.5
	if r.has("heading"):
		_text(_bold, Vector2(left + 10, y + 15), r.heading.text.get_slice("\n", 0), 11, Color("#c8c8c8"))
		return
	if r.has("problem"):
		for i in r.problem.size():
			_text(_font, Vector2(left + 10, y + 13 + i * 16), r.problem[i], 12, Color("#f0a29c") if r.error else Color("#dcb766"))
		return
	if r.has("top"):
		var b := Rect2(left + 10, y + 4, _wide(_font, TOP, 12) + 14, 19)
		_plate(b, Color(1, 1, 1, 0.05) if unreal else Color("#454545"), 4 if unreal else 3)
		_text(_font, Vector2(left + 17, y + 17.5), TOP, 12, Color("#8d8f8c") if unreal else Color("#c8c8c8"))
		_zones.append({"rect": b, "what": "top", "box": box})
		return
	if r.has("more"):
		var x_ := left + 10
		for m: String in r.more:
			var label := "+ " + ("else if" if blueprint and m == "elif" else m)
			var b := Rect2(x_, y + 2, _wide(_font, label, 12) + 14, 19)
			_plate(b, Color(1, 1, 1, 0.05) if unreal else Color("#454545"), 4 if unreal else 3)
			_text(_font, Vector2(x_ + 7, y + 15.5), label, 12, Color("#8d8f8c") if unreal else Color("#c8c8c8"))
			_zones.append({"rect": b, "what": "more", "box": box, "more": m})
			x_ += b.size.x + 6
		return
	if r.has("pin"):
		_pin(Vector2(left + (15 if unreal else 0), y + tall / 2), r.pin, unreal)
	var x := left + (10 if not unreal else 26 if r.has("pin") else 11)
	if r.has("label"):
		_text(_font, Vector2(x, base), r.label, 12, Color("#c9b98f") if r.get("word", false) else Color("#a0a0a0"))
		x += _wide(_font, r.label, 12) + 8
	if r.has("name"):
		_text(_font, Vector2(x, base), r.name.text, 12, _type(r.name.colour))
		x += maxf(_wide(_font, r.name.text, 12), 74.0) + 8
	if r.has("rest"):
		_text(_font, Vector2(x, base), r.rest, 12, Color("#a0a0a0"))
	var end := right - 8
	if r.has("decl"):
		_zones.append({"rect": Rect2(left, y, box.size.x, tall), "what": "row", "box": box, "decl": r.decl})
		if r.has("gives") and r.gives.pin.has("name"):
			_zones.append({"rect": Rect2(left, y, x - left - 6, tall), "what": "give", "box": box, "decl": r.decl, "name": r.gives.pin.name, "colour": _type(r.gives.pin.colour), "start": Vector2(right - (13 if unreal else 0), y + tall / 2)})
		if _hover == "row " + r.decl:
			var gap := 40.0 if unreal else 22.0
			_text(_bold, Vector2(right - gap, base), "×", 14, Color("#e0e0e0"))
			_zones.append({"rect": Rect2(right - gap - 4, y, 17, tall), "what": "undecl", "box": box, "decl": r.decl})
	if r.has("flow"):
		_text(_font, Vector2(right - 20 - _wide(_font, r.flow.label, 12), base), r.flow.label, 12, Color("#a0a0a0"))
		var p := Vector2(right - (12 if unreal else 9), y + tall / 2)
		var full := false
		for s: Array in box.slots:
			full = full or (s[0] == r.flow.slot and not s[2].is_empty())
		var shape := PackedVector2Array([_t(p + Vector2(-5, -5)), _t(p + Vector2(0, -5)), _t(p + Vector2(5, 0)), _t(p + Vector2(0, 5)), _t(p + Vector2(-5, 5))])
		if full:
			draw_colored_polygon(shape, Color("#f1eee6") if unreal else Color("#c4c4c4"))
		else:
			shape.append(shape[0])
			draw_polyline(shape, Color("#f1eee6") if unreal else Color("#c4c4c4"), maxf(1, 1.4 * _zoom), true)
		end = right - 26 - _wide(_font, r.flow.label, 12)
		_zones.append({"rect": Rect2(end, y, right + 8 - end, tall), "what": "wire", "box": box, "at": {"into": r.flow.slot}, "start": p})
	elif r.has("gives"):
		var w := _wide(_font, r.gives.name, 12)
		_text(_font, Vector2(right - (24 if unreal else 10) - w, base), r.gives.name, 12, Color("#e0e0e0"))
		_pin(Vector2(right - (13 if unreal else 0), y + tall / 2), r.gives.pin)
		if w:
			end = right - 18 - w
		if unreal:
			end -= 14
		if r.gives.pin.has("name"):
			_zones.append({"rect": Rect2(end, y, right + 8 - end, tall), "what": "give", "box": box, "name": r.gives.pin.name, "colour": _type(r.gives.pin.colour), "start": Vector2(right - (13 if unreal else 0), y + tall / 2)})
		if r.has("decl"):
			end -= 18
	var values: Array = r.get("values", [])
	for i in values.size():
		# The last field takes the room that is left, like the fields of the inspector.
		x = _draw_value(values[i], x, y + 3, box, 19, end - x if i == values.size() - 1 and not unreal else 0.0) + 7


func _draw_value(v: Dictionary, x: float, y: float, box: Box, tall: float, wide := 0.0) -> float:
	var shown := _value_text(v, box)
	var r := Rect2(x, y, maxf(maxf(_wide(_mono, shown, 12) + 14, 34.0), wide), tall)
	if unreal:
		_plate(r, Color("#060707"), 5, Color("#777b86") if _hover == v.id else Color("#3d4047"))
	else:
		_plate(r, Color(0, 0, 0, 0.4) if tall < 19 else Color("#1a1a1a"), 3, Color("#6a6a6a") if _hover == v.id else Color.TRANSPARENT)
	var at := x + 7
	var left := shown.length()
	var cut: bool = shown.length() < v.text.length()
	for p: Dictionary in v.pieces:
		var t: String = p.text.left(left)
		if cut and t and t.length() == left:
			t = t.left(-1) + "…"
		left -= t.length()
		var lit: bool = p.has("use") and p.use == _hover
		if lit:
			_plate(Rect2(at - 1, y + 2, _wide(_mono, t, 12) + 2, tall - 4), Color(_type(p.colour), 0.3), 2)
		_text(_mono, Vector2(at, y + 14), t, 12, _type(p.colour) if p.has("colour") else Color("#e5e5e5"))
		at += _wide(_mono, t, 12)
	_zones.append({"rect": r, "what": "value", "box": box, "value": v})
	return r.end.x


func _pin(at: Vector2, pin: Dictionary, open := false) -> void:
	var c := _type(pin.colour)
	if unreal:
		var k := 5.5
		draw_circle(_t(at), (k + 2) * _zoom, Color(c, 0.14), true, -1, true)
		if pin.get("many", false):
			_plate(Rect2(at - Vector2(k, k) * 0.9, Vector2(k, k) * 1.8), Color("#08090a") if open else c, 2, c, 2.5)
		elif open:
			draw_circle(_t(at), (k - 1.2) * _zoom, Color("#08090a"), true, -1, true)
			draw_circle(_t(at), (k - 1.2) * _zoom, c, false, maxf(1, 2.3 * _zoom), true)
		else:
			draw_circle(_t(at), k * _zoom, c, true, -1, true)
	elif pin.get("many", false):
		var k := 5.0
		draw_colored_polygon(PackedVector2Array([_t(at + Vector2(0, -k)), _t(at + Vector2(k, 0)), _t(at + Vector2(0, k)), _t(at + Vector2(-k, 0))]), c)
	else:
		draw_circle(_t(at), 5.0 * _zoom, Color("#151515"), true, -1, true)
		draw_circle(_t(at), 4.0 * _zoom, c, true, -1, true)
	if pin.has("key"):
		_zones.append({"rect": Rect2(at - Vector2(40, 10), Vector2(50, 20)), "what": "pin", "key": pin.key, "at": at, "colour": c})


## One small sign for each kind of node, so a kind can be told apart without its colour.
func _draw_sign(kind: String, at: Vector2) -> void:
	var lines: Array = {
		"script": [[1, 4, 13, 4], [1, 8, 13, 8], [1, 12, 13, 12]], "on": [[8, 1, 3, 8], [3, 8, 7, 8], [7, 8, 6, 14], [6, 14, 12, 6], [12, 6, 8, 6], [8, 6, 8, 1]],
		"fn": [[11, 2, 8, 3], [8, 3, 6, 14], [4, 7, 10, 7]], "var": [[7, 2, 12, 7], [12, 7, 7, 12], [7, 12, 2, 7], [2, 7, 7, 2]], "assign": [[2, 5, 12, 5], [2, 10, 12, 10]],
		"do": [[3, 2, 12, 7.5], [12, 7.5, 3, 13], [3, 13, 3, 2]], "method": [[3, 2, 12, 7.5], [12, 7.5, 3, 13], [3, 13, 3, 2]], "if": [[2, 7.5, 6, 7.5], [6, 7.5, 11, 3], [6, 7.5, 11, 12]],
		"match": [[2, 7.5, 12, 7.5], [2, 7.5, 11, 3], [2, 7.5, 11, 12]], "loop": [[12, 7, 10, 11], [10, 11, 5, 12], [5, 12, 2, 8], [2, 8, 4, 3], [4, 3, 10, 3], [10, 3, 10, 0]], "end": [[2, 3, 2, 12], [2, 12, 12, 12]],
		"emit": [[2, 7.5, 4, 7.5], [6, 5, 7, 7.5], [7, 7.5, 6, 10], [9, 2, 11, 7.5], [11, 7.5, 9, 13]],
	}[kind]
	for l: Array in lines:
		draw_line(_t(at + Vector2(l[0], l[1])), _t(at + Vector2(l[2], l[3])), Color.WHITE, maxf(1, 1.3 * _zoom), true)


## From where the name under the pointer is made to every place that uses it.
func _draw_values() -> void:
	if not _hover.contains(":"):
		return
	var from: Variant = null
	for z: Dictionary in _zones:
		if z.what == "pin" and z.key == _hover:
			from = z
	if not from:
		return
	for z: Dictionary in _zones:
		if z.what != "value" or not z.value.pieces.any(func(p: Dictionary) -> bool: return p.get("use", "") == _hover):
			continue
		var a := _t(from.at)
		var b := _t(Vector2(z.box.pos.x, z.rect.get_center().y))
		if absf(a.y - b.y) < 3 and absf(a.x - b.x) < z.box.size.x * _zoom + 4:
			continue
		var g := maxf(50, absf(b.x - a.x) / 3)
		draw_polyline(_curve(a, a + Vector2(g, 0), b - Vector2(g, 0), b), from.colour, 2.0 * _zoom, true)


# ---------------------------------------------------------------- pointer and keys

func _zone(at: Vector2) -> Dictionary:
	var p := (at - _cam) / _zoom
	for i in range(_zones.size() - 1, -1, -1):
		if _zones[i].what != "pin" and _zones[i].rect.has_point(p):
			return _zones[i]
	return {}


func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		_moved(event)
	elif event is InputEventMouseButton:
		_pressed(event)
	elif event is InputEventPanGesture:
		_cam -= event.delta * 18 * _unit
		_follow()
	elif event is InputEventMagnifyGesture:
		_zoom_to(event.factor, event.position)
	elif event is InputEventKey and event.pressed:
		_typed(event)


func _zoom_to(by: float, at: Vector2) -> void:
	var z := clampf(_zoom * by, 0.25 * _unit, 2.0 * _unit)
	_cam = at - (at - _cam) * (z / _zoom)
	_zoom = z
	_follow()


func _follow() -> void:
	_close_field()
	_close_menu()
	queue_redraw()


func _pressed(e: InputEventMouseButton) -> void:
	if e.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
		if e.pressed:
			_zoom_to(1.1 if e.button_index == MOUSE_BUTTON_WHEEL_UP else 1 / 1.1, e.position)
		return accept_event()
	if e.button_index in [MOUSE_BUTTON_RIGHT, MOUSE_BUTTON_MIDDLE]:
		accept_event()
		if e.pressed:
			_drag = {"pan": e.position, "cam": _cam, "busy": _field != null or _menu != null}
			return
		var still: bool = _drag.has("pan") and _drag.pan.distance_to(e.position) < 5 * _unit and not _drag.busy
		_drag = {}
		if still and e.button_index == MOUSE_BUTTON_RIGHT and _zone(e.position).is_empty():
			_open_menu(_place_near(e.position), e.position)
		return
	if e.button_index != MOUSE_BUTTON_LEFT:
		return
	accept_event()
	if not e.pressed:
		return _released(e)
	# A click beside an open menu or field only closes it.
	var busy := _field != null or _menu != null
	var z := _zone(e.position)
	if _menu and z.get("what", "") == "plus":
		return _menu_go(z.plus.at)
	_close_menu()
	_close_field(true)
	grab_focus()
	z = _zone(e.position)
	match z.get("what", ""):
		"":
			_choose([])
			_drag = {"from": e.position, "frame": Rect2(e.position, Vector2.ZERO), "busy": busy}
		"plus":
			if z.plus.has("label"):
				return _open_menu(z.plus.at)
			_drag = {"from": e.position, "pull": z.plus.at, "start": z.plus.pos}
		"wire":
			_drag = {"from": e.position, "pull": z.at, "start": z.start}
		"give":
			_drag = {"from": e.position, "give": z.name, "start": z.start, "colour": z.colour}
		"top":
			_open_menu({"top": true}, _t(z.rect.position + Vector2(0, z.rect.size.y)))
		"undecl":
			_do("remove", [z.decl])
		"row":
			_choose([])
		"value":
			_choose([z.box.n.id] if z.box != _script else [])
			_edit_value(z)
		"note":
			_edit_comment(z.box.n.id, z.rect, z.box.n.comment.text)
		"fold":
			if not _folded.erase(z.box.n.id):
				_folded[z.box.n.id] = true
			refresh()
		"delete":
			_do("remove", [z.box.n.id])
		"more":
			var id: String = z.box.n.id
			if _do("grow", [id], {}, z.more) and z.more == "else" and _boxes.has(id):
				_choose([id])
				_open_menu({"into": _boxes[id].n.slots[-1].id})
		"group":
			var ids: Array[String] = []
			for b: Box in z.all:
				ids.append(b.n.id)
			_choose(ids)
			_drag = {"from": e.position, "move": ids, "zone": z}
		_:
			var box: Box = z.box
			if box == _script:
				return _choose([])
			if e.shift_pressed and _sel:
				return _extend(box)
			if not box.n.id in _sel:
				_choose([box.n.id])
				chosen.emit(int(box.n.line))
			if box.parent:
				_drag = {"from": e.position, "move": _sel.duplicate()}


func _moved(e: InputEventMouseMotion) -> void:
	if _drag.has("pan"):
		_cam = _drag.cam + e.position - _drag.pan
		return _follow()
	if _drag.has("frame"):
		_drag.frame = Rect2(_drag.from, e.position - _drag.from).abs()
		_frame_choose()
		return queue_redraw()
	if _drag.has("pull") or _drag.has("give"):
		if _drag.from.distance_to(e.position) > 5 * _unit:
			_drag.pulled = e.position
		_drag.erase("goal")
		var over := _zone(e.position)
		if _drag.has("give"):
			if over.get("what", "") == "value":
				_drag.goal = over.rect
		elif over.has("box") and _can_go(over.box, _drag.pull):
			_drag.goal = Rect2(over.box.pos, over.box.size)
		return queue_redraw()
	if _drag.has("move") and _drag.from.distance_to(e.position) > 6 * _unit:
		_drag.moving = true
		_drop = {}
		var best := 110.0 * _unit
		for p: Dictionary in _plus:
			var d := _t(p.pos).distance_to(e.position)
			if d < best and not p.has("label"):
				best = d
				_drop = p
		mouse_default_cursor_shape = CURSOR_MOVE
		return queue_redraw()
	var z := _zone(e.position)
	var now := ""
	_drag.erase("plus")
	if z.get("what", "") == "value":
		now = z.value.id
		# The name under the pointer, if there is one.
		var x: float = (e.position.x - _cam.x) / _zoom - z.rect.position.x - 7
		for p: Dictionary in z.value.pieces:
			var w := _wide(_mono, p.text, 12)
			if x >= 0 and x < w and p.has("use"):
				now = p.use
			x -= w
	elif z.get("what", "") == "plus":
		now = "plus"
		_drag.plus = z.plus
	elif z.get("what", "") in ["row", "undecl"] or (z.get("what", "") == "give" and z.has("decl")):
		now = "row " + z.decl
	elif z.has("box"):
		now = z.box.n.id
	for pin: Dictionary in _zones:
		if pin.what == "pin" and not now.begins_with("row ") and pin.rect.has_point((e.position - _cam) / _zoom):
			now = pin.key
	mouse_default_cursor_shape = CURSOR_IBEAM if z.get("what", "") in ["value", "note"] else CURSOR_POINTING_HAND if z.get("what", "") in ["plus", "fold", "delete", "more", "top", "undecl"] else CURSOR_CROSS if z.get("what", "") in ["wire", "give"] else CURSOR_ARROW
	if now != _hover:
		_hover = now
		queue_redraw()


func _released(e: InputEventMouseButton) -> void:
	var drag := _drag
	_drag = {}
	mouse_default_cursor_shape = CURSOR_ARROW
	if drag.has("frame") and not drag.busy and drag.from.distance_to(e.position) < 5 * _unit:
		_open_menu(_place_near(e.position), e.position)
	elif drag.has("pull"):
		var over := _zone(e.position)
		if not drag.has("pulled"):
			_open_menu(drag.pull)
		elif over.has("box"):
			if _can_go(over.box, drag.pull):
				_do("move", [over.box.n.id], drag.pull)
			else:
				said.emit("It cannot go there. Let go on empty space for a new node.", true)
		else:
			_open_menu(drag.pull, e.position)
	elif drag.has("give"):
		var over := _zone(e.position)
		if not drag.has("pulled"):
			said.emit("Drag %s onto a field to use it there, or to empty space for a new node." % drag.give, false)
		elif over.get("what", "") == "value":
			_do("value", [over.value.id], {}, drag.give)
		elif over.has("box"):
			said.emit("Let go on a field of the node, or on empty space.", true)
		else:
			var at := _place_near(e.position, drag.give)
			if at.has("end"):
				said.emit("%s cannot be used anywhere yet. Add an event first." % drag.give, true)
			else:
				_open_menu(at, e.position, drag.give)
	elif drag.has("moving"):
		var goal := _drop
		_drop = {}
		queue_redraw()
		if not goal.is_empty():
			_do("move", drag.move, goal.at)
	elif drag.has("zone"):
		_edit_comment(drag.zone.box.n.id, drag.zone.rect, drag.zone.box.n.comment.text)
	elif drag.has("move") and drag.move.size() > 1:
		var z := _zone(e.position)
		if z.has("box"):
			_choose([z.box.n.id])
	queue_redraw()


func _choose(ids: Array) -> void:
	_sel.assign(ids.duplicate())
	queue_redraw()


## Shift+click: everything from the first chosen step to this one.
func _extend(box: Box) -> void:
	var first: Box = _boxes[_sel[0]]
	if not box in first.siblings:
		return _choose([box.n.id])
	var a := first.siblings.find(first)
	var b := first.siblings.find(box)
	var ids: Array[String] = []
	for i in range(mini(a, b), maxi(a, b) + 1):
		ids.append(first.siblings[i].n.id)
	_choose(ids)


## A frame chooses what it touches. Steps of different blocks count as the step around them.
func _frame_choose() -> void:
	var hit: Array[Box] = []
	for id: String in _boxes:
		var box: Box = _boxes[id]
		if box != _script and _drag.frame.intersects(_r(Rect2(box.pos, box.size))):
			hit.append(box)
	var depth := func(b: Box) -> int:
		var d := 0
		while b.parent:
			b = b.parent
			d += 1
		return d
	while hit.size() > 1 and hit.any(func(b: Box) -> bool: return b != hit[0] and b.siblings != hit[0].siblings):
		var deep: int = hit.map(depth).max()
		if deep == 0:
			hit = [hit[0]]
			break
		var up: Array[Box] = []
		for b in hit:
			var to: Box = b.parent if depth.call(b) == deep else b
			if not to in up:
				up.append(to)
		hit = up
	if hit.is_empty():
		return _choose([])
	var order := hit[0].siblings if hit[0].siblings else hit
	var places := hit.map(func(b: Box) -> int: return order.find(b))
	var ids: Array[String] = []
	for i in range(places.min(), places.max() + 1):
		ids.append(order[i].n.id)
	_choose(ids)


func _typed(e: InputEventKey) -> void:
	if e.is_command_or_control_pressed() and not e.shift_pressed and e.keycode in [KEY_C, KEY_X, KEY_V, KEY_D]:
		accept_event()
		_clipboard(e.keycode)
	elif e.keycode == KEY_SPACE:
		accept_event()
		_open_menu(_next_of(_boxes[_sel[-1]]) if _sel else _place_near(size / 2))
	elif e.keycode in [KEY_F, KEY_HOME] and not e.is_command_or_control_pressed():
		accept_event()
		fit()
	elif e.keycode == KEY_ESCAPE:
		_choose([])
	elif e.keycode in [KEY_DELETE, KEY_BACKSPACE] and _sel:
		accept_event()
		_do("remove", _sel)
	elif e.keycode == KEY_C and not e.is_command_or_control_pressed() and _sel:
		accept_event()
		comment()
	elif e.keycode in [KEY_ENTER, KEY_KP_ENTER] and _sel:
		accept_event()
		_open_menu(_next_of(_boxes[_sel[-1]]))
	elif e.keycode in [KEY_UP, KEY_DOWN, KEY_LEFT, KEY_RIGHT] and _sel:
		accept_event()
		var box: Box = _boxes[_sel[0]]
		var row: Array[Box] = box.siblings if box.siblings else _roots
		var i := row.find(box)
		var to: Box = null
		match e.keycode:
			KEY_DOWN:
				to = row[i + 1] if i + 1 < row.size() else null
			KEY_UP:
				to = row[i - 1] if i > 0 else null
			KEY_LEFT:
				to = box.parent
			KEY_RIGHT:
				for s: Array in box.slots:
					if not to and s[2]:
						to = s[2][0]
		if to:
			_choose([to.n.id])
			chosen.emit(int(to.n.line))
			_bring(Rect2(to.pos, to.size))


## Chooses the innermost node on a line of the text.
func reveal(line: int) -> void:
	if has_focus() or (_field and _field.has_focus()):
		return
	var hit: Box = null
	for id: String in _boxes:
		var box: Box = _boxes[id]
		if box != _script and int(box.n.line) <= line and line <= int(box.n.last) and (not hit or int(box.n.line) >= int(hit.n.line)):
			hit = box
	if hit and _sel != [hit.n.id]:
		_choose([hit.n.id])
		_bring(Rect2(hit.pos, hit.size))


func _bring(r: Rect2) -> void:
	var on := _r(r)
	var pad := 30 * _unit
	if on.end.x > size.x - pad:
		_cam.x -= on.end.x - size.x + pad
	if on.position.x < pad and size.x > 0:
		_cam.x += minf(pad - on.position.x, 100000)
	if on.end.y > size.y - pad:
		_cam.y -= on.end.y - size.y + pad
	if on.position.y < pad:
		_cam.y += pad - on.position.y
	queue_redraw()


# ---------------------------------------------------------------- edits

func _do(what: String, ids: Array, at := {}, value := "") -> bool:
	var got: Dictionary = ask.call({"do": "edit", "text": text, "what": what, "ids": ids, "at": at, "value": value})
	if got.has("problem") or not got.has("text"):
		said.emit(got.get("problem", "The compiler did not answer."), true)
		return false
	var next := ""
	if what == "remove":
		# The neighbour is chosen next, so that Delete can go on.
		var box: Box = _boxes.get(ids[0])
		if box and box.parent:
			var i := box.siblings.find(box)
			var near: Box = box.siblings[i + ids.size()] if i + ids.size() < box.siblings.size() else box.siblings[i - 1] if i > 0 else box.parent
			next = near.n.id
		_sel.clear()
	edited.emit(got.text)
	if _boxes.has(next):
		_choose([next])
	return true


func comment() -> void:
	var box: Box = _boxes[_sel[0]]
	if box.n.has("comment") and int(box.n.covers) >= _sel.size():
		var r := box.note
		for g: Array in _groups:
			if g[1] == box:
				r = Rect2(g[0].position, Vector2(g[0].size.x, 27))
		return _edit_comment(box.n.id, r, box.n.comment.text)
	if _do("comment", _sel, {}, "Comment"):
		comment()


func _edit_comment(id: String, r: Rect2, old: String) -> void:
	_open_field(r, old.replace("\n", " / "), "", func(now: String) -> bool: return now == old.replace("\n", " / ") or _do("comment", [id], {}, now.replace(" / ", "\n")))


func _edit_value(z: Dictionary) -> void:
	var id: String = z.value.id
	_open_field(z.rect, z.value.text, "value", func(now: String) -> bool: return now == z.value.text or now.strip_edges().is_empty() or _do("value", [id], {}, now))


func _plus_for(at: Dictionary, exact := false) -> Dictionary:
	for p: Dictionary in _plus:
		if p.at == at:
			return p
	return {} if exact else _plus[-1]


## Where the next step goes: inside an event, function, if or loop that is still empty, otherwise behind it.
func _next_of(box: Box) -> Dictionary:
	return {"into": box.n.slots[0].id} if not box.parent or (box.n.slots and box.n.slots[0].items.is_empty()) else {"after": box.n.id}


## The place a new node most likely belongs to: the nearest +, rather above or left of the pointer than below or right of it.
## With a name: only where that name can be used.
func _place_near(at: Vector2, name_ := "") -> Dictionary:
	var all := []
	for p: Dictionary in _plus:
		if not p.at.has("end"):
			var d := at - _t(p.pos)
			all.append([d.length() * (1.6 if d.x < -30 * _unit or d.y < -30 * _unit else 1.0), p.at])
	all.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0])
	for p: Array in all:
		if name_.is_empty() or name_ in ask.call({"do": "names", "text": text, "at": p[1]}).get("names", []):
			return p[1]
	return {"end": true}


## Can this node go to that place? Not into itself.
func _can_go(box: Box, at: Dictionary) -> bool:
	if not box.parent or box.n.id == at.get("after", ""):
		return false
	for id: String in _boxes:
		var b: Box = _boxes[id]
		if id == at.get("after", "") or b.n.slots.any(func(s: Dictionary) -> bool: return s.id == at.get("into", "")):
			while b:
				if b == box:
					return false
				b = b.parent
			return true
	return true


## Everything on the screen.
func fit() -> void:
	var all := Rect2(_script.pos, _script.size) if _script else Rect2(0, 0, 1, 1)
	for id: String in _boxes:
		all = all.merge(Rect2(_boxes[id].pos, _boxes[id].size))
	var pad := 30 * _unit
	_zoom = clampf(minf((size.x - 2 * pad) / all.size.x, (size.y - 2 * pad) / all.size.y), 0.25 * _unit, _unit)
	_cam = Vector2(pad, pad)
	_follow()


## Copy, cut, paste and duplicate. What is copied is text, so it also goes into the script or another program.
func _clipboard(key: Key) -> void:
	if key != KEY_V and _sel.is_empty():
		return said.emit("Click a node first.", true)
	if key == KEY_V:
		if _copied.is_empty():
			return said.emit("Nothing is copied yet. Choose a node and press Ctrl+C.", true)
		var root := _copied.begins_with("on ") or _copied.begins_with("func ") or _copied.begins_with("fn ") or _copied.begins_with("recp ") or _copied.contains("\non ") or _copied.contains("\nfunc ")
		if not root and _sel.is_empty():
			return said.emit("Click the node that the copy should follow, then press Ctrl+V.", true)
		_insert({"end": true} if root else _next_of(_boxes[_sel[-1]]), _copied)
		return
	var got: String = ask.call({"do": "copy", "text": text, "ids": _sel}).get("text", "")
	if got.is_empty():
		return
	if key == KEY_D:
		if not _boxes[_sel[0]].parent:
			return said.emit("An event or function can only be there once.", true)
		_insert({"after": _sel[-1]}, got)
		return
	_copied = got
	DisplayServer.clipboard_set(got)
	if key == KEY_X:
		_do("remove", _sel.duplicate())


## Adds lines and chooses the new node. {} when it did not work; the reason was said.
func _insert(at: Dictionary, what: String) -> Dictionary:
	var got: Dictionary = ask.call({"do": "edit", "text": text, "what": "insert", "at": at, "value": what})
	if got.has("problem") or not got.has("text"):
		said.emit(got.get("problem", "The compiler did not answer."), true)
		return {}
	edited.emit(got.text)
	if got.get("node") and _boxes.has(got.node):
		_choose([got.node])
		var box: Box = _boxes[got.node]
		_bring(Rect2(box.pos, box.size))
	return got


# ---------------------------------------------------------------- the menu for a new node

func add_node() -> void:
	grab_focus()
	_open_menu(_next_of(_boxes[_sel[-1]]) if _sel else _place_near(size / 2) if _boxes.size() > 1 else {"end": true})


## As in Blueprint: type any part of a name, or a whole line. Without typing, the likely next ones are on top. `from` is a value
## that was dragged here.
func _open_menu(at: Dictionary, where := Vector2.INF, from := "") -> void:
	_close_menu()
	_close_field(true)
	if where == Vector2.INF:
		var p := _plus_for(at)
		_bring(Rect2(p.pos - Vector2(10, 10), Vector2(20, 20)))
		where = _t(p.pos) + Vector2(0, 14) * _unit
	_menu_at = at
	_menu_from = from
	_menu_pinned = {}
	var hot := Color("#ff8a3d") if unreal else Color("#ededed")
	_menu = PanelContainer.new()
	_menu.z_index = 12
	var back := StyleBoxFlat.new()
	back.bg_color = Color("#121316") if unreal else Color("#262626")
	back.border_color = hot if unreal else Color("#555555")
	back.set_border_width_all(maxi(1, int(_unit)))
	back.set_corner_radius_all(int(6 * _unit))
	back.set_content_margin_all(8 * _unit)
	back.shadow_color = Color(0, 0, 0, 0.5)
	back.shadow_size = int(10 * _unit)
	_menu.add_theme_stylebox_override("panel", back)
	var column := VBoxContainer.new()
	_menu.add_child(column)
	_menu_goal = RichTextLabel.new()
	_menu_goal.bbcode_enabled = true
	_menu_goal.fit_content = true
	_menu_goal.autowrap_mode = TextServer.AUTOWRAP_OFF
	_menu_goal.clip_contents = true
	_menu_goal.mouse_filter = MOUSE_FILTER_IGNORE
	column.add_child(_menu_goal)
	_menu_line = LineEdit.new()
	_menu_line.placeholder_text = "What to do with %s?" % from if from else "Search an event, like tick" if at.has("end") else "Search a node, or type a line"
	_menu_line.add_theme_font_override("font", _mono)
	column.add_child(_menu_line)
	_menu_list = ItemList.new()
	_menu_list.focus_mode = FOCUS_NONE
	_menu_list.size_flags_vertical = SIZE_EXPAND_FILL
	_menu_list.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	column.add_child(_menu_list)
	var wide := minf(400 * _unit, size.x - 16)
	var tall := minf(400 * _unit, size.y - 16)
	_menu.size = Vector2(wide, tall)
	_menu.custom_minimum_size = Vector2(wide, tall)
	_menu.position = Vector2(clampf(where.x, 8, maxf(8, size.x - wide - 8)), clampf(where.y + 8, 8, maxf(8, size.y - tall - 8)))
	add_child(_menu)
	_menu_line.gui_input.connect(_menu_key)
	_menu_line.text_changed.connect(func(_now: String) -> void: _menu_search())
	_menu_list.item_clicked.connect(func(i: int, _at: Vector2, _button: int) -> void: _menu_take(_menu_list.get_item_metadata(i)))
	var line := _menu_line
	_menu_line.focus_exited.connect(func() -> void: (func() -> void: if is_instance_valid(line) and _menu_line == line and not line.has_focus(): _close_menu()).call_deferred())
	_menu_line.grab_focus()
	_menu_search()


func _close_menu() -> void:
	if not _menu:
		return
	_menu.queue_free()
	_menu = null
	_menu_line = null
	_found = []
	queue_redraw()


## Another + was clicked while the menu is open: the node goes there, and what was typed stays.
func _menu_go(at: Dictionary) -> void:
	_menu_at = at
	_menu_pinned = {}
	_menu_line.grab_focus.call_deferred()
	_menu_search()


## Where the node goes that is chosen in the menu.
func _target() -> Dictionary:
	var i := _menu_list.get_selected_items()
	var k: Variant = _menu_list.get_item_metadata(i[0]) if i else null
	return _found[k].at if k != null and k < _found.size() else _menu_at


func _menu_search() -> void:
	var query := _menu_line.text
	_found = ask.call({"do": "nodes", "text": text, "at": _menu_at, "query": query, "from": _menu_from, "names": "blueprint" if blueprint else "recipe"}).get("choices", [])
	if query.is_empty():
		_menu_pinned = {}
	if _menu_pinned and _found and _found[0].group == "As typed":
		_found = [_found[0].merged({"at": _menu_pinned}, true)]
	_menu_list.clear()
	var group := ""
	for k in _found.size():
		var c: Dictionary = _found[k]
		if query.is_empty() and c.group != group:
			group = c.group
			var h := _menu_list.add_item(group.to_upper(), null, false)
			_menu_list.set_item_disabled(h, true)
			_menu_list.set_item_custom_fg_color(h, Color("#8f8f8f"))
		var i := _menu_list.add_item("%s     %s" % [c.title, c.about], _dot(_colour_of(c.kind)))
		_menu_list.set_item_metadata(i, k)
		_menu_list.set_item_tooltip(i, c.about)
	if _found.is_empty():
		_menu_list.add_item("No node is called that. Enter adds it as a line, if it can be read." if query else "Nothing fits here.", null, false)
	_menu_step(1, -1)


## A small square in the colour of a kind of node.
func _dot(c: Color) -> Texture2D:
	var key := "dot" + c.to_html()
	if not _pictures.has(key):
		var k := int(11 * _unit)
		var image := Image.create(k, k, false, Image.FORMAT_RGB8)
		image.fill(c)
		_pictures[key] = ImageTexture.create_from_image(image)
	return _pictures[key]


## The next line up or down that can be chosen.
func _menu_step(by: int, from: int) -> void:
	var count := _menu_list.item_count
	for n in count:
		from = posmod(from + by, count)
		if _menu_list.get_item_metadata(from) != null:
			_menu_list.select(from)
			_menu_list.ensure_current_is_visible()
			break
	_menu_goal.text = "[color=#a0a0a0]%s[/color]" % _place_text(_target())
	queue_redraw()


## "after print, in on tick": where a new node goes, in words.
func _place_text(at: Dictionary) -> String:
	if at.has("end"):
		return "A new block of its own"
	if at.has("top"):
		return "At the top of the script"
	var title := func(b: Box) -> String: return "[color=#f0f0f0]%s[/color]" % (b.n.word + " " + (b.n.target.text + " " if b.n.has("target") else "") + b.n.title).strip_edges().replace("[", "[lb]")
	if at.has("after"):
		return "Goes after " + title.call(_boxes[at.after]) if _boxes.has(at.after) else ""
	for id: String in _boxes:
		var b: Box = _boxes[id]
		for k in b.n.slots.size():
			if b.n.slots[k].id == at.into:
				var part := ""
				if b.n.kind == "if" and k:
					var full: bool = not b.n.get("more", []).has("else")
					part = "[color=#f0f0f0]%s[/color] of " % ("else" if full and k == b.n.slots.size() - 1 else "elif")
				return "Goes %sinside %s%s" % ["first " if b.n.slots[k].items else "", part, title.call(b)]
	return ""


func _menu_key(event: InputEvent) -> void:
	var e := event as InputEventKey
	if not e or not e.pressed:
		return
	var i := _menu_list.get_selected_items()
	var at := i[0] if i else -1
	match e.keycode:
		KEY_ESCAPE:
			_menu_line.accept_event()
			_close_menu()
			grab_focus()
		KEY_DOWN:
			_menu_line.accept_event()
			_menu_step(1, at)
		KEY_UP:
			_menu_line.accept_event()
			_menu_step(-1, at)
		KEY_ENTER, KEY_KP_ENTER, KEY_TAB:
			_menu_line.accept_event()
			if e.keycode == KEY_TAB and e.shift_pressed:
				return _step_out()
			_menu_take(_menu_list.get_item_metadata(at) if at >= 0 else null)


func _menu_take(k: Variant) -> void:
	var c: Dictionary = _found[k] if k != null and k < _found.size() else {}
	var line: String = c.get("text", _menu_line.text.strip_edges())
	if line.is_empty():
		_close_menu()
		return grab_focus()
	if c.has("name"):
		# It needs a name: choose it, then Enter.
		_menu_line.text = line
		_menu_pinned = c.at
		_menu_search()
		_menu_line.grab_focus()
		_menu_line.select(int(c.name[0]), int(c.name[1]))
		_menu_line.caret_column = int(c.name[1])
		return
	var before: String = _menu_at.get("after", "")
	var dragged := not _menu_from.is_empty()
	var got := _insert(c.get("at", _menu_at), line)
	if got.is_empty():
		return
	_close_menu()
	grab_focus()
	if line == "else" and _boxes.has(before):
		_choose([before])
		return _open_menu({"into": _boxes[before].n.slots[-1].id})
	# Its first value is ready for typing, unless it was typed or dragged here already.
	if got.get("field") and c.get("group", "As typed") != "As typed" and not dragged:
		_edit_field.call_deferred(got.field)


## Opens the field of a value, once the new node is drawn.
func _edit_field(id: String) -> void:
	await RenderingServer.frame_post_draw
	for z: Dictionary in _zones:
		if z.what == "value" and z.value.id == id and not _field and not _menu:
			return _edit_value(z)


func _step_out() -> void:
	for id: String in _boxes:
		var box: Box = _boxes[id]
		var inside: bool = box.slots.any(func(s: Array) -> bool: return _menu_at.get("into", "") == s[0] or s[2].any(func(b: Box) -> bool: return b.n.id == _menu_at.get("after", "")))
		if inside and box.parent:
			return _menu_go({"after": box.n.id})


func _open_field(r: Rect2, old: String, mode: String, done: Callable) -> void:
	_close_field()
	_close_menu()
	_bring(r)
	_field = LineEdit.new()
	_field.text = old
	_field.add_theme_font_override("font", _mono)
	_field.add_theme_font_size_override("font_size", roundi(12 * _zoom))
	_field.set_meta("mode", mode)
	_field.z_index = 9
	var where := _r(r)
	add_child(_field)
	_field.position = where.position - Vector2(2, 3)
	_field.size = Vector2(maxf(where.size.x + 6, 180 * _unit), where.size.y + 6)
	_field.expand_to_text_length = true
	_field_done = done
	_field.gui_input.connect(_field_key)
	_field.text_changed.connect(func(_now: String) -> void: _suggest())
	_field.grab_focus()
	_field.select_all()
	var field := _field
	_field.focus_exited.connect(func() -> void: (func() -> void: if is_instance_valid(field) and _field == field: _close_field(true)).call_deferred())


## `keep`: write what is in it, as when clicking elsewhere.
func _close_field(keep := false) -> void:
	if not _field:
		return
	var field := _field
	_field = null
	_popup.hide()
	_choices = []
	if keep and field.get_meta("mode") in ["value", ""]:
		_field_done.call(field.text)
	field.queue_free()


func _field_key(event: InputEvent) -> void:
	var e := event as InputEventKey
	if not e or not e.pressed:
		return
	var i := _popup.get_selected_items()
	var at := i[0] if i else -1
	match e.keycode:
		KEY_SPACE:
			if e.is_command_or_control_pressed():
				_field.accept_event()
				_suggest(true)
		KEY_ESCAPE:
			_field.accept_event()
			if _choices:
				_choices = []
				return _popup.hide()
			_close_field()
			grab_focus()
		KEY_DOWN, KEY_UP:
			if _choices:
				_field.accept_event()
				at = posmod(at + (1 if e.keycode == KEY_DOWN else -1 if at >= 0 else 0), _choices.size())
				_popup.select(at)
				_popup.ensure_current_is_visible()
		KEY_TAB:
			_field.accept_event()
			if _choices and not e.shift_pressed:
				_take(maxi(0, at))
		KEY_ENTER, KEY_KP_ENTER:
			_field.accept_event()
			if at >= 0:
				return _take(at)
			var field := _field
			if _field_done.call(field.text):
				if _field == field:
					_close_field()
				if not _field:
					grab_focus()


## `asked`: with Ctrl+Space. Otherwise it waits for two letters.
func _suggest(asked := false) -> void:
	var mode: String = _field.get_meta("mode")
	if mode.is_empty():
		return
	var before := _field.text.left(_field.caret_column)
	var word := before.length() - before.rstrip("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789").length()
	var wanted := asked or word > 1 or before.left(before.length() - word).ends_with(".")
	_choices = ask.call({"do": "field", "text": text, "before": before, "mode": mode, "asked": asked}).get("choices", []) if wanted else []
	_popup.clear()
	for c: Dictionary in _choices:
		_popup.add_item("%s    %s" % [c.text.trim_suffix("(") + ("(…)" if c.text.ends_with("(") else ""), c.about.left(60)])
	_popup.visible = not _choices.is_empty()
	_popup.size = Vector2(380 * _unit, 0)
	_popup.position = _field.position + Vector2(0, _field.size.y + 3)
	_popup.move_to_front()


## Puts a suggestion in. A call gets its closing bracket, with the cursor between the two.
func _take(i: int) -> void:
	if not _field or i >= _choices.size():
		return
	var c: Dictionary = _choices[i]
	var at := _field.caret_column
	var before := _field.text.left(at - int(c.replaces))
	var after := _field.text.substr(at)
	var close := ")" if c.text.ends_with("(") and not after.begins_with("(") else "\"" if c.text.ends_with("\"") else ""
	_field.text = before + c.text + close + after
	_field.caret_column = (before + c.text).length()
	_field.grab_focus()
	_choices = []
	_popup.hide()
