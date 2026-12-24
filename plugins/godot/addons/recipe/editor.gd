# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

## The Recipe tab at the top of Godot: the scripts of the project, the open one as text and as nodes, and what is wrong.
@tool
extends VBoxContainer

const Nodes := preload("nodes.gd")
const Colours := preload("colours.gd")
## Not KIND_SIGNAL for events: Godot then keeps the first list while you go on typing.
const KINDS := {"function": CodeEdit.KIND_FUNCTION, "variable": CodeEdit.KIND_VARIABLE, "constant": CodeEdit.KIND_CONSTANT, "type": CodeEdit.KIND_CLASS, "event": CodeEdit.KIND_ENUM, "member": CodeEdit.KIND_MEMBER}

var plugin: EditorPlugin
var path := ""
var _saved := ""
var _problems := []

var _list := ItemList.new()
var _code := CodeEdit.new()
var _nodes := Nodes.new()
var _bad := ItemList.new()
var _state := Label.new()
var _title := Label.new()
var _colours := Colours.new()
var _timer := Timer.new()
var _new := ConfirmationDialog.new()
var _new_name := LineEdit.new()
var _buttons := {}
## Suggestions: asked for with Ctrl+Space, and picked with the arrows.
var _asked := false
var _picked := false


func _ready() -> void:
	name = "Recipe"
	size_flags_vertical = SIZE_EXPAND_FILL
	size_flags_horizontal = SIZE_EXPAND_FILL
	var scale := EditorInterface.get_editor_scale()
	var bar := HBoxContainer.new()
	add_child(bar)
	_button(bar, "new", "New Script…", "Add", _ask_new)
	_button(bar, "save", "Save", "Save", save)
	_button(bar, "build", "Build All", "Play", func() -> void: save(); plugin.build())
	bar.add_child(VSeparator.new())
	_button(bar, "add", "Add to Selected Node", "Node", _add_to_node)
	_title.size_flags_horizontal = SIZE_EXPAND_FILL
	_title.clip_text = true
	bar.add_child(_title)
	_button(bar, "node", "Add Node", "", func() -> void: _nodes.add_node()).tooltip_text = "Or click empty space between the nodes, or press Space there"
	_button(bar, "fit", "Fit", "", func() -> void: _nodes.fit()).tooltip_text = "Show all nodes (F)"
	_button(bar, "undo", "", "UndoRedo", func() -> void: _code.undo()).tooltip_text = "Undo (Ctrl+Z)"
	var look := OptionButton.new()
	look.add_item("Kitchen Style")
	look.add_item("Unreal Style")
	look.tooltip_text = "How the nodes look"
	look.item_selected.connect(func(i: int) -> void: _nodes.unreal = i == 1; _remember("unreal", i == 1); _nodes.refresh())
	bar.add_child(look)
	var names := OptionButton.new()
	names.add_item("Recipe Names")
	names.add_item("Blueprint Names")
	names.tooltip_text = "What the nodes are called"
	names.item_selected.connect(func(i: int) -> void: _nodes.blueprint = i == 1; _remember("blueprint", i == 1); _look())
	bar.add_child(names)
	_nodes.unreal = _remembered("unreal")
	_nodes.blueprint = _remembered("blueprint")
	look.select(int(_nodes.unreal))
	names.select(int(_nodes.blueprint))
	_button(bar, "web", "Open in Browser", "ExternalLink", _open_page).tooltip_text = "The same nodes with a few more comforts, in your web browser"

	var side := HSplitContainer.new()
	side.size_flags_vertical = SIZE_EXPAND_FILL
	add_child(side)
	_list.custom_minimum_size.x = 170 * scale
	_list.item_selected.connect(func(i: int) -> void: open(_list.get_item_metadata(i)))
	side.add_child(_list)
	var tall := VSplitContainer.new()
	tall.size_flags_horizontal = SIZE_EXPAND_FILL
	side.add_child(tall)
	var halves := HSplitContainer.new()
	halves.size_flags_vertical = SIZE_EXPAND_FILL
	tall.add_child(halves)
	_set_up_code(scale)
	halves.add_child(_code)
	_nodes.size_flags_horizontal = SIZE_EXPAND_FILL
	_nodes.size_flags_stretch_ratio = 1.6
	_nodes.ask = _ask
	_nodes.edited.connect(_take_text)
	_nodes.chosen.connect(_go_to_line)
	_nodes.said.connect(_say)
	halves.add_child(_nodes)
	_bad.custom_minimum_size.y = 84 * scale
	_bad.item_selected.connect(_go_to_problem)
	tall.add_child(_bad)
	add_child(_state)

	_timer.one_shot = true
	_timer.wait_time = 0.05
	_timer.timeout.connect(_look)
	add_child(_timer)
	_new.title = "New Recipe Script"
	var box := VBoxContainer.new()
	var hint := Label.new()
	hint.text = "What should it be called? For example: Player"
	box.add_child(hint)
	box.add_child(_new_name)
	_new.add_child(box)
	_new.register_text_enter(_new_name)
	_new.confirmed.connect(_make_new)
	add_child(_new)
	visibility_changed.connect(func() -> void: if is_visible_in_tree(): _shown())
	_enable()


func _button(bar: Container, key: String, text: String, icon: String, action: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.flat = true
	b.focus_mode = FOCUS_NONE
	var theme := EditorInterface.get_editor_theme()
	if theme.has_icon(icon, "EditorIcons"):
		b.icon = theme.get_icon(icon, "EditorIcons")
	b.pressed.connect(action)
	bar.add_child(b)
	_buttons[key] = b
	return b


func _set_up_code(scale: float) -> void:
	var theme := EditorInterface.get_editor_theme()
	_code.size_flags_horizontal = SIZE_EXPAND_FILL
	_code.gutters_draw_line_numbers = true
	_code.draw_tabs = false
	_code.indent_use_spaces = true
	_code.indent_size = 4
	_code.caret_blink = true
	_code.highlight_current_line = true
	_code.scroll_smooth = true
	_code.auto_brace_completion_enabled = true
	_code.auto_brace_completion_pairs = {"(": ")", "[": "]", "\"": "\""}
	_code.code_completion_enabled = true
	_code.code_completion_prefixes = [".", " ", ":"]
	_code.add_theme_font_override("font", theme.get_font("source", "EditorFonts"))
	_code.add_theme_font_size_override("font_size", theme.get_font_size("source_size", "EditorFonts"))
	_colours.ask = _ask
	_code.syntax_highlighter = _colours
	_code.code_completion_requested.connect(_complete)
	_code.text_changed.connect(_typed)
	_code.gui_input.connect(_key)
	_code.caret_changed.connect(func() -> void: _hint(); _nodes.reveal(_code.get_caret_line()))
	_code.placeholder_text = "Pick a script on the left, or make a new one."


func _remember(key: String, value: bool) -> void:
	EditorInterface.get_editor_settings().set_project_metadata("recipe", key, value)


func _remembered(key: String) -> bool:
	return EditorInterface.get_editor_settings().get_project_metadata("recipe", key, false)


func _ask(what: Dictionary) -> Dictionary:
	return plugin.service.ask(what.merged({"path": path.trim_prefix("res://")}))


func _say(text: String, bad := false) -> void:
	_state.text = text
	_state.add_theme_color_override("font_color", Color("#f0a29c") if bad else get_theme_color("font_color", "Editor"))


func _enable() -> void:
	for key: String in ["save", "add", "web", "undo", "node", "fit"]:
		_buttons[key].disabled = path.is_empty()
	_code.editable = not path.is_empty()
	_title.text = "   %s%s" % [path.trim_prefix("res://"), "  (not saved)" if path and _code.text != _saved else ""]


# ---------------------------------------------------------------- files

func _shown() -> void:
	files_changed()
	if path.is_empty() and _list.item_count:
		open(_list.get_item_metadata(0))
	elif not plugin.service.start():
		_wait()


## The compiler takes a moment to start.
func _wait() -> void:
	_say(plugin.service.trouble, plugin.service.trouble != "Starting…")
	if plugin.service.trouble == "Starting…":
		await get_tree().create_timer(0.15).timeout
		if plugin.service.start():
			_say("")
			_look()
			plugin.build()
		else:
			_wait()


func files_changed() -> void:
	var all: Array[String] = plugin.scripts()
	_list.clear()
	for file in all:
		var i := _list.add_item(file.get_file().get_basename(), plugin.icon())
		_list.set_item_metadata(i, file)
		_list.set_item_tooltip(i, file)
		if file == path:
			_list.select(i)
	if path and not path in all:
		path = ""
		_saved = ""
		_code.text = ""
		_nodes.clear()
	elif path:
		# Changed in another editor: follow, unless there is something here that would get lost.
		var text := FileAccess.get_file_as_string(path).replace("\r\n", "\n")
		if text != _saved:
			if _code.text == _saved:
				_put_text(text)
				_look()
			_saved = text
	_enable()


func open(file: String) -> void:
	if file == path:
		return
	save()
	path = file
	_saved = FileAccess.get_file_as_string(file).replace("\r\n", "\n")
	_colours.forget()
	_code.text = _saved
	_code.clear_undo_history()
	_nodes.start_fresh()
	files_changed()
	if plugin.service.start():
		_look()
	else:
		_wait()


func save() -> void:
	if path.is_empty() or _code.text == _saved:
		return
	# A tidy layout, as in every other editor. Not while it cannot be read.
	var tidy := _ask({"do": "format", "text": _code.text})
	if tidy.has("text") and tidy.text != _code.text:
		_put_text(tidy.text)
	if _ask({"do": "save", "text": _code.text}).has("time"):
		_saved = _code.text
	else:
		var file := FileAccess.open(path, FileAccess.WRITE)
		file.store_string(_code.text)
		file.close()
		_saved = _code.text
	plugin.saved(path)
	_enable()
	_look()
	plugin.build()


func _ask_new() -> void:
	_new_name.text = ""
	_new.popup_centered(Vector2i(360, 120))
	_new_name.grab_focus()


func _make_new() -> void:
	var name_ := _new_name.text.strip_edges().to_pascal_case().validate_filename()
	var word := ""
	for c in name_:
		if c.is_valid_ascii_identifier() or (c.is_valid_int() and word):
			word += c
	if word.is_empty():
		return
	var folder := path.get_base_dir() if path else "res://scripts"
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(folder))
	var file := folder.path_join(word.to_snake_case() + ".recp")
	if not FileAccess.file_exists(file):
		var f := FileAccess.open(file, FileAccess.WRITE)
		f.store_string("script %s\n\non start\n    log(\"Hello\")\n" % word)
		f.close()
	EditorInterface.get_resource_filesystem().scan()
	open(file)


## Puts the built script on a node under the chosen 3D node.
func _add_to_node() -> void:
	save()
	if not plugin.build():
		return _say("This script has a mistake, so it was not built. See the list below.", true)
	var target: Node3D = null
	for node in EditorInterface.get_selection().get_selected_nodes():
		if node is Node3D:
			target = node
			break
	if not target:
		return _say("Choose a 3D node in the Scene dock first, for example a CharacterBody3D.", true)
	var file: String = plugin.built_script(path)
	if file.is_empty():
		return _say("The built script was not found.", true)
	var script: Script = load(file)
	if file.get_extension() == "cs":
		_say("For C#, press Build (the hammer) first if the new class is not known yet.")
	var node := Node.new()
	node.set_script(script)
	node.name = file.get_file().get_basename().trim_suffix("_recipe").trim_suffix("Recipe").to_pascal_case() + "Recipe"
	var root := EditorInterface.get_edited_scene_root()
	var undo := plugin.get_undo_redo()
	undo.create_action("Add Recipe Script")
	undo.add_do_method(target, "add_child", node, true)
	undo.add_do_property(node, "owner", root)
	undo.add_do_reference(node)
	undo.add_undo_method(target, "remove_child", node)
	undo.commit_action()
	EditorInterface.edit_node(node)
	_say("Added %s to %s." % [node.name, target.name])


func _open_page() -> void:
	save()
	var url: String = plugin.service.page(path, _code.get_caret_line())
	if url:
		OS.shell_open(url)


# ---------------------------------------------------------------- the text

## Changes the text as one step of undo, and keeps the cursor where it was.
func _put_text(text: String) -> void:
	if text == _code.text:
		return
	var line := _code.get_caret_line()
	var column := _code.get_caret_column()
	var old := _code.text
	var a := 0
	while a < mini(old.length(), text.length()) and old[a] == text[a]:
		a += 1
	var b := 0
	while b < mini(old.length(), text.length()) - a and old[old.length() - 1 - b] == text[text.length() - 1 - b]:
		b += 1
	var from := _place(old, a)
	var to := _place(old, old.length() - b)
	_code.begin_complex_operation()
	_code.remove_text(from.y, from.x, to.y, to.x)
	_code.insert_text(text.substr(a, text.length() - a - b), from.y, from.x)
	_code.end_complex_operation()
	_code.set_caret_line(mini(line, _code.get_line_count() - 1), false)
	_code.set_caret_column(column, false)


func _place(text: String, at: int) -> Vector2i:
	var before := text.left(at)
	return Vector2i(at - before.rfind("\n") - 1, before.count("\n"))


func _at() -> int:
	var out := _code.get_caret_column()
	for i in _code.get_caret_line():
		out += _code.get_line(i).length() + 1
	return out


func _typed() -> void:
	# else goes back under its if by itself
	var line := _code.get_line(_code.get_caret_line())
	if line.strip_edges() in ["else", "elif"] and line.begins_with(" ") and _code.get_caret_column() == line.length():
		var deep := int(_ask({"do": "deep", "text": _code.text, "pos": _at()}).get("spaces", 0))
		if deep:
			_code.remove_text(_code.get_caret_line(), 0, _code.get_caret_line(), deep)
	_timer.start()
	_enable()
	var before := _code.get_line(_code.get_caret_line()).left(_code.get_caret_column())
	# One letter fits too much to be a help.
	var word := before.length() - before.rstrip("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789").length()
	_asked = false
	_picked = false
	if word > 1 or before.left(before.length() - word).ends_with(".") or before.ends_with(": ") or before.begins_with("on "):
		_code.request_code_completion(true)
	else:
		_code.cancel_code_completion()


func _key(event: InputEvent) -> void:
	var key := event as InputEventKey
	if not key or not key.pressed or not _code.editable:
		return
	var open_ := not _code.get_code_completion_options().is_empty()
	if open_ and key.keycode in [KEY_UP, KEY_DOWN]:
		_picked = true
	elif key.keycode == KEY_SPACE and key.is_command_or_control_pressed():
		_code.accept_event()
		_asked = true
		_picked = true
		_code.request_code_completion(true)
	elif key.keycode in [KEY_ENTER, KEY_KP_ENTER] and not key.is_command_or_control_pressed() and not key.shift_pressed and not (open_ and _picked):
		# Enter is a new line, unless a suggestion was picked with the arrows. Tab takes the first one.
		_code.accept_event()
		_code.cancel_code_completion()
		_code.begin_complex_operation()
		if _code.has_selection():
			_code.delete_selection()
		var at := _at()
		var got := _ask({"do": "enter", "text": _code.text, "pos": at})
		_code.insert_text_at_caret(got.get("text", "\n"))
		if int(got.get("back", 0)):
			_code.set_caret_line(_code.get_caret_line() - 1)
			_code.set_caret_column(_code.get_line(_code.get_caret_line()).length())
		_code.end_complex_operation()
	elif key.keycode == KEY_SLASH and key.is_command_or_control_pressed():
		_code.accept_event()
		_toggle_comments()
	elif key.keycode == KEY_S and key.is_command_or_control_pressed() and not key.shift_pressed:
		save() # and Godot saves the scene as well


func _toggle_comments() -> void:
	var a := _code.get_selection_from_line() if _code.has_selection() else _code.get_caret_line()
	var b := _code.get_selection_to_line() if _code.has_selection() else a
	var off := true
	for i in range(a, b + 1):
		var line := _code.get_line(i).strip_edges()
		off = off and (line.is_empty() or line.begins_with("#"))
	_code.begin_complex_operation()
	for i in range(a, b + 1):
		var line := _code.get_line(i)
		var text := line.strip_edges(true, false)
		var pad := line.left(line.length() - text.length())
		if text:
			_code.set_line(i, pad + (text.trim_prefix("#").trim_prefix(" ") if off else "# " + text))
	_code.end_complex_operation()
	_timer.start()


func _complete() -> void:
	var got := _ask({"do": "choices", "text": _code.text, "pos": _at(), "asked": _asked})
	if got.get("choices", []).is_empty():
		return _code.cancel_code_completion()
	var before := _code.get_line(_code.get_caret_line()).left(_code.get_caret_column())
	var word := 0
	while word < before.length() and (before[-1 - word].is_valid_ascii_identifier() or before[-1 - word].is_valid_int()):
		word += 1
	for choice: Dictionary in got.get("choices", []):
		var text: String = choice.text
		# The brackets are closed by the editor when the cursor is right behind them.
		# Godot replaces the word before the cursor. Some choices are longer, like `on tick(dt)` for `on ti`: the rest is there already.
		_code.add_code_completion_option(KINDS.get(choice.kind, CodeEdit.KIND_PLAIN_TEXT), text.trim_suffix("(").trim_suffix("\"") + ("(…)" if text.ends_with("(") else ""), text.substr(maxi(0, int(choice.replaces) - word)), _colours.tint("fun" if choice.kind == "function" else ""))
	_code.update_code_completion_options(false)


func _hint() -> void:
	if not path or not _code.has_focus():
		return
	var line := _code.get_line(_code.get_caret_line()).left(_code.get_caret_column())
	var help: Variant = _ask({"do": "choices", "text": _code.text, "pos": _at()}).get("help") if line.contains("(") else null
	if help is Dictionary:
		var parts: Array[String] = []
		for i in help.inputs.size():
			parts.append(("\uFFFF%s\uFFFF" if i == int(help.at) else "%s") % help.inputs[i])
		_code.set_code_hint("%s(%s)\n%s" % [help.name, ", ".join(parts), help.about])
		_code.set_code_hint_draw_below(false)
	else:
		_code.set_code_hint("")


# ---------------------------------------------------------------- nodes and problems

func _look() -> void:
	if path.is_empty():
		return
	var got := _ask({"do": "look", "text": _code.text, "view": true, "names": "blueprint" if _nodes.blueprint else "recipe"})
	if got.is_empty():
		return
	for i in _code.get_line_count():
		_code.set_line_background_color(i, Color.TRANSPARENT)
	for p: Dictionary in got.problems:
		if int(p.line) < _code.get_line_count():
			_code.set_line_background_color(int(p.line), Color(0.88, 0.35, 0.32, 0.17) if p.error else Color(0.85, 0.7, 0.3, 0.1))
	if got.has("view"):
		_nodes.text = _code.text
		_nodes.show_view(got.view)
	_nodes.waiting = not got.complete
	_nodes.queue_redraw()
	var first: Array = got.problems.filter(func(p: Dictionary) -> bool: return p.error)
	_say("Line %d: %s" % [int(first[0].line) + 1, first[0].text] if first else "No mistakes.", not first.is_empty())
	_enable()


## An edit on the nodes.
func _take_text(text: String) -> void:
	_put_text(text)
	_timer.stop()
	_look()


func _go_to_line(line: int) -> void:
	if _code.has_focus() or line >= _code.get_line_count():
		return
	_code.set_caret_line(line)
	_code.set_caret_column(0)
	_code.center_viewport_to_caret()


func built(got: Dictionary) -> void:
	refresh_problems()
	var kept: Array[String] = []
	for line: Dictionary in got.lines:
		if line.error and line.text.contains("was changed by hand"):
			kept.append(line.text.get_slice(":", 0))
	if kept:
		_bad.add_item("Changed by hand, so left alone: %s. Click here to overwrite." % ", ".join(kept))
		_bad.set_item_metadata(_bad.item_count - 1, "force")
		_bad.set_item_custom_fg_color(_bad.item_count - 1, Color("#dcb766"))


func refresh_problems() -> void:
	_bad.clear()
	var got := _ask({"do": "check"})
	if got.is_empty():
		_bad.add_item(plugin.service.trouble if plugin.service.trouble else "The compiler did not answer.")
		return
	for file: Dictionary in got.get("files", []):
		for p: Dictionary in file.problems:
			var i := _bad.add_item("%s, line %d: %s" % [file.path, int(p.line) + 1, p.text])
			_bad.set_item_metadata(i, ["res://" + String(file.path), int(p.line)])
			_bad.set_item_custom_fg_color(i, Color("#f0a29c") if p.error else Color("#dcb766"))
	if _bad.item_count == 0:
		_bad.add_item("No mistakes in any script.", null, false)


func _go_to_problem(i: int) -> void:
	var goal: Variant = _bad.get_item_metadata(i)
	if goal is String:
		plugin.build.call_deferred(true)
	if goal is Array:
		open(goal[0])
		_code.grab_focus()
		_code.set_caret_line(goal[1])
		_code.center_viewport_to_caret()
