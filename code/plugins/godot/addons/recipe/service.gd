# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

## Runs the Recipe compiler in the background and asks it things. It is a small program (bin/recipe.mjs) that needs Node.js; only
## this computer can reach it, and it ends when Godot ends.
@tool
extends RefCounted

const READY := "res://.godot/recipe_service.json"

## Why it does not run, in words for the user. Empty when all is well.
var trouble := ""
var _pid := -1
var _port := 0
var _token := ""
var _http := HTTPClient.new()
var _since := 0


## Starts it if needed. True once it answers.
func start() -> bool:
	if _port and OS.is_process_running(_pid):
		return true
	if _pid > 0 and OS.is_process_running(_pid):
		return _read_ready()
	var ready := ProjectSettings.globalize_path(READY)
	if FileAccess.file_exists(READY):
		DirAccess.remove_absolute(ready)
	_port = 0
	var args: Array[String] = ["serve", "--root=" + ProjectSettings.globalize_path("res://").trim_suffix("/"), "--ready=" + ready, "--parent=%d" % OS.get_process_id()]
	var script := ProjectSettings.globalize_path((get_script() as Script).resource_path.get_base_dir() + "/bin/recipe.mjs")
	for command: Array in _commands(script):
		_pid = OS.create_process(command[0], command[1] + args)
		if _pid > 0:
			_since = Time.get_ticks_msec()
			trouble = "Starting…"
			return false
	trouble = "Recipe needs Node.js 22 or newer. Install it from nodejs.org, then start Godot again. If it is installed: Editor Settings > Recipe > Node Path."
	return false


## Ways to run the compiler, best first: [program, first arguments].
func _commands(script: String) -> Array:
	var out := []
	var settings := EditorInterface.get_editor_settings()
	var chosen := String(settings.get_setting("recipe/node_path")) if settings.has_setting("recipe/node_path") else ""
	var nodes: Array[String] = []
	if chosen:
		nodes.append(chosen)
	if OS.get_name() == "Windows":
		nodes.append_array([OS.get_environment("ProgramFiles") + "/nodejs/node.exe", OS.get_environment("LOCALAPPDATA") + "/Programs/nodejs/node.exe", "node.exe"])
	else:
		nodes.append_array(["/usr/local/bin/node", "/opt/homebrew/bin/node", "/usr/bin/node", "node"])
	for node in nodes:
		if node.is_absolute_path() and not FileAccess.file_exists(node):
			continue
		var version := []
		if OS.execute(node, ["--version"], version) == 0 and String(version[0]).trim_prefix("v").to_int() >= 20:
			out.append([node, [script]])
			break
	return out


func _read_ready() -> bool:
	if not FileAccess.file_exists(READY):
		if Time.get_ticks_msec() - _since > 15000:
			trouble = "The Recipe compiler does not answer."
		return false
	var got: Variant = JSON.parse_string(FileAccess.get_file_as_string(READY))
	if not got is Dictionary:
		return false
	_port = int(got.port)
	_token = got.token
	trouble = ""
	return true


func stop() -> void:
	if _pid > 0 and OS.is_process_running(_pid):
		OS.kill(_pid)
	_pid = -1
	_port = 0
	if FileAccess.file_exists(READY):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(READY))


## Asks one thing and waits for the answer: a few milliseconds. {} when something is wrong; then `problem` may say what.
func ask(what: Dictionary) -> Dictionary:
	if not start():
		return {}
	for attempt in 2:
		var answer: Variant = _send(JSON.stringify(what))
		if answer is Dictionary:
			return answer
		_http.close()
	return {}


func _send(body: String) -> Variant:
	var until := Time.get_ticks_msec() + 20000
	if _http.get_status() != HTTPClient.STATUS_CONNECTED:
		_http.close()
		_http.connect_to_host("127.0.0.1", _port)
		while _http.get_status() in [HTTPClient.STATUS_CONNECTING, HTTPClient.STATUS_RESOLVING] and Time.get_ticks_msec() < until:
			_http.poll()
			OS.delay_usec(200)
	if _http.request(HTTPClient.METHOD_POST, "/api", ["x-recipe-token: " + _token, "content-type: application/json"], body) != OK:
		return null
	while _http.get_status() == HTTPClient.STATUS_REQUESTING and Time.get_ticks_msec() < until:
		_http.poll()
		OS.delay_usec(200)
	var data := PackedByteArray()
	while _http.get_status() == HTTPClient.STATUS_BODY and Time.get_ticks_msec() < until:
		_http.poll()
		var chunk := _http.read_response_body_chunk()
		if chunk.is_empty():
			OS.delay_usec(200)
		else:
			data.append_array(chunk)
	return JSON.parse_string(data.get_string_from_utf8()) if not data.is_empty() else null


## The page with the full node view, for a browser.
func page(path: String, line: int) -> String:
	return "http://127.0.0.1:%d/?token=%s&file=%s&line=%d" % [_port, _token, path.trim_prefix("res://").uri_encode(), line] if start() else ""
