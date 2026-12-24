# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

# world.recp with real physics, keys and navigation. Ends with one line of JSON that the test reads.
extends Node3D

const R := preload("res://gen/recipe_prelude.gd")

var bridge: RefCounted
## C# scripts are always a child of the body, and their properties start with a capital.
var cs := ResourceLoader.exists("res://Bridge.cs")
var lines: Array[String] = []


func _ready() -> void:
	R.on_message = heard
	if cs:
		bridge = load("res://Bridge.cs").new()
		bridge.Listen(heard)
	box(StaticBody3D.new(), "Wall", Vector3(3, 0, 0), Vector3(0.2, 4, 40))
	var area := Area3D.new()
	box(area, "Zone", Vector3(0, 0, -12), Vector3(6, 2, 2))

	# Slides along the wall. The script is a child here, and on the body itself for the next one.
	var walker := body("Walker", Vector3.ZERO, "walk", Vector3(2, 0, -2), false)
	var keys := body("Keys", Vector3(-3, 0, 0), "keys", Vector3.ZERO, true)
	var passer := body("Passer", Vector3(0, 0, -8), "walk", Vector3(0, 0, -4), false)
	var zone := script("zone", Vector3.ZERO)
	area.add_child(zone)

	# A floor with a hole in the middle: the way from left to right goes around it.
	var region := NavigationRegion3D.new()
	var mesh := NavigationMesh.new()
	mesh.vertices = PackedVector3Array([Vector3(-20, 0, 10), Vector3(-10, 0, 10), Vector3(-10, 0, 11), Vector3(-20, 0, 11), Vector3(-20, 0, 16), Vector3(-10, 0, 16), Vector3(-10, 0, 17), Vector3(-20, 0, 17), Vector3(-19, 0, 11), Vector3(-19, 0, 16)])
	mesh.add_polygon(PackedInt32Array([0, 1, 2, 8, 3]))
	mesh.add_polygon(PackedInt32Array([3, 8, 9, 4]))
	mesh.add_polygon(PackedInt32Array([4, 9, 5, 6, 7]))
	region.navigation_mesh = mesh
	add_child(region)
	await get_tree().physics_frame
	await get_tree().physics_frame
	var path := Node3D.new()
	path.name = "Path"
	path.position = Vector3(-11, 0, 10.5)
	path.add_child(script("path", Vector3(-11, 0, 16.5)))
	add_child(path)

	key(KEY_D, true)
	key(KEY_W, true)
	key(KEY_SPACE, true)
	var west := 0.0
	for i in 60:
		await get_tree().physics_frame
		west = minf(west, path.position.x)
	key(KEY_SPACE, false)
	key(KEY_D, false)
	key(KEY_W, false)
	for i in 360:
		await get_tree().physics_frame
		west = minf(west, path.position.x)
	print("RESULT " + JSON.stringify({ "lines": lines, "walker": spot(walker), "keys": spot(keys), "passer": spot(passer), "path": spot(path), "west": west }))
	R.on_message = Callable()
	if bridge:
		bridge.Quiet()
	get_tree().quit()


func heard(kind: String, text: String, _node: String) -> void:
	lines.append(text if kind == "log" else "problem: " + text)


func spot(node: Node3D) -> Array:
	return [node.position.x, node.position.y, node.position.z]


func script(mode: String, goal: Vector3) -> Node:
	var node: Node = load("res://gen/TesterRecipe.cs" if cs else "res://gen/tester_recipe.gd").new()
	node.set("Mode" if cs else "mode", mode)
	node.set("Goal" if cs else "goal", goal)
	return node


func box(node: Node3D, title: String, at: Vector3, size: Vector3) -> void:
	node.name = title
	node.position = at
	var shape := CollisionShape3D.new()
	shape.shape = BoxShape3D.new()
	shape.shape.size = size
	node.add_child(shape)
	add_child(node)


func body(title: String, at: Vector3, mode: String, goal: Vector3, on_itself: bool) -> CharacterBody3D:
	var node := CharacterBody3D.new()
	if on_itself and not cs:
		node.set_script(load("res://gen/tester_recipe.gd"))
		node.set("mode", mode)
	else:
		node.add_child(script(mode, goal))
	box(node, title, at, Vector3.ONE * 0.5)
	return node


func key(code: Key, down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)
