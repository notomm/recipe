# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

@tool
extends EditorPlugin

const Service := preload("service.gd")
const Editor := preload("editor.gd")
const RecipeFile := preload("recipe_file.gd")
const TARGET := "recipe/build/language"
const FOLDER := "recipe/build/folder"

var service := Service.new()
var editor: Editor
## When every script was last saved, to notice changes from other editors.
var _times := {}
## Godot should look for new files, as soon as it is not busy with that.
var _scan := false


func _enter_tree() -> void:
	_setting(TARGET, "GDScript", {"type": TYPE_STRING, "hint": PROPERTY_HINT_ENUM, "hint_string": "GDScript,C#"})
	_setting(FOLDER, "res://recipe", {"type": TYPE_STRING, "hint": PROPERTY_HINT_DIR})
	var settings := EditorInterface.get_editor_settings()
	if not settings.has_setting("recipe/node_path"):
		settings.set_setting("recipe/node_path", "")
	settings.set_initial_value("recipe/node_path", "", false)
	settings.add_property_info({"name": "recipe/node_path", "type": TYPE_STRING, "hint": PROPERTY_HINT_GLOBAL_FILE})
	editor = Editor.new()
	editor.plugin = self
	EditorInterface.get_editor_main_screen().add_child(editor)
	editor.hide()
	EditorInterface.get_resource_filesystem().filesystem_changed.connect(_look_for_changes)
	_scan = true
	service.start()


func _exit_tree() -> void:
	EditorInterface.get_resource_filesystem().filesystem_changed.disconnect(_look_for_changes)
	editor.queue_free()
	service.stop()


func _process(_delta: float) -> void:
	if _scan and not EditorInterface.get_resource_filesystem().is_scanning():
		_scan = false
		EditorInterface.get_resource_filesystem().scan()


func _setting(name: String, value: Variant, info: Dictionary) -> void:
	if not ProjectSettings.has_setting(name):
		ProjectSettings.set_setting(name, value)
	ProjectSettings.set_initial_value(name, value)
	ProjectSettings.set_as_basic(name, true)
	ProjectSettings.add_property_info(info.merged({"name": name}))


func _has_main_screen() -> bool:
	return true


func _get_plugin_name() -> String:
	return "Recipe"


func _get_plugin_icon() -> Texture2D:
	return icon()


## Read by hand: when a project is opened for the first time, Godot starts plugins before it has imported any picture.
static func icon() -> Texture2D:
	var image := Image.new()
	image.load_svg_from_string(FileAccess.get_file_as_string("res://addons/recipe/icon.svg"), EditorInterface.get_editor_scale())
	return ImageTexture.create_from_image(image)


func _make_visible(visible: bool) -> void:
	if editor:
		editor.visible = visible


func _handles(object: Object) -> bool:
	return object is RecipeFile


func _edit(object: Object) -> void:
	if object is RecipeFile and editor:
		editor.open(object.resource_path)


## Ctrl+S anywhere in Godot, and Play, save what is open here too.
func _save_external_data() -> void:
	editor.save()


func _build() -> bool:
	editor.save()
	return build()


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_IN and editor:
		_look_for_changes()


## Every script of the project, as res:// paths.
func scripts(folder := "res://") -> Array[String]:
	var out: Array[String] = []
	for file in DirAccess.get_files_at(folder):
		if file.get_extension() == "recp":
			out.append(folder.path_join(file))
	for sub in DirAccess.get_directories_at(folder):
		if not sub.begins_with(".") and sub != "addons" and not FileAccess.file_exists(folder.path_join(sub).path_join(".gdignore")):
			out.append_array(scripts(folder.path_join(sub)))
	return out


func _look_for_changes() -> void:
	var now := {}
	for path in scripts():
		now[path] = FileAccess.get_modified_time(path)
	var changed := now != _times
	_times = now
	if changed and not now.is_empty():
		editor.files_changed()
		if service.start():
			build()


## Remembers a script that was saved from here, so it is not taken for a change from outside.
func saved(path: String) -> void:
	_times[path] = FileAccess.get_modified_time(path)


## Turns all scripts into code. True when nothing is wrong.
func build(force := false) -> bool:
	var csharp: bool = ProjectSettings.get_setting(TARGET) == "C#"
	var got := service.ask({"do": "build", "target": "csharp" if csharp else "godot", "out": String(ProjectSettings.get_setting(FOLDER)).trim_prefix("res://"), "force": force})
	if got.is_empty():
		editor.refresh_problems()
		return false
	editor.built(got)
	var files := EditorInterface.get_resource_filesystem()
	var fresh := false
	for name: String in got.changed:
		var path := "res://" + name
		if ResourceLoader.has_cached(path) and path.get_extension() == "gd":
			# Scenes that use the script see its new properties at once.
			var script := load(path) as GDScript
			script.source_code = FileAccess.get_file_as_string(path)
			script.reload(true)
		if files.get_file_type(path).is_empty():
			fresh = true
		else:
			files.update_file(path)
	_scan = _scan or fresh
	return got.ok


## The built script of a .recp file, or "".
func built_script(path: String) -> String:
	var found := RegEx.create_from_string("(?m)^\\s*script\\s+(\\w+)").search(FileAccess.get_file_as_string(path))
	if not found:
		return ""
	var folder: String = ProjectSettings.get_setting(FOLDER)
	for file in DirAccess.get_files_at(folder):
		if file.get_extension() in ["gd", "cs"]:
			var head := FileAccess.open(folder.path_join(file), FileAccess.READ).get_line()
			if head.contains(" from %s." % path.get_file()):
				return folder.path_join(file)
	return ""
