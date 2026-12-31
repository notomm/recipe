# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

## Shows .recp files in the FileSystem dock. Godot finds this by its class name.
@tool
class_name RecipeFormatLoader
extends ResourceFormatLoader


func _get_recognized_extensions() -> PackedStringArray:
	return ["recp"]


func _handles_type(type: StringName) -> bool:
	return type == &"Resource"


func _get_resource_type(path: String) -> String:
	return "Resource" if path.get_extension() == "recp" else ""


## Gives the file its own icon in the dock.
func _get_resource_script_class(path: String) -> String:
	return "RecipeFile" if path.get_extension() == "recp" else ""


func _load(path: String, _original: String, _threads: bool, _cache: int) -> Variant:
	return preload("recipe_file.gd").new() if FileAccess.file_exists(path) else ERR_FILE_NOT_FOUND
