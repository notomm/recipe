# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

# Plays the sample game with the keys, like a person: loses once by standing still, starts again, and then wins. Copied into the
# built game by tests/game.test.ts, which reads the lines that start with BOT.
extends SceneTree


func _initialize() -> void:
	seed(int(OS.get_environment("BOT_SEED")))
	change_scene_to_file("res://kitchen.tscn")
	go.call_deferred()


func shown(tag: String) -> String:
	return (get_first_node_in_group(tag) as Label3D).text


func note(what: String) -> void:
	print("BOT %s | %s | %s | message %s | cheese %d" % [what, shown("title"), shown("status"), get_first_node_in_group("message").visible, get_nodes_in_group("cheese").size()])


func press(action: String) -> void:
	Input.action_press(action)
	for i in 3:
		await physics_frame
	Input.action_release(action)


func cell(at: Vector3) -> Vector2i:
	return Vector2i(roundi(at.x), roundi(-at.z))


func go() -> void:
	for i in 10:
		await physics_frame
	note("title")
	await press("jump")
	note("started")
	for i in 60 * 120:
		await physics_frame
		if shown("title") == "CAUGHT!":
			break
	note("waited")
	await press("jump")
	for i in 10:
		await physics_frame
	note("again")
	await press("jump")
	var frames := 0
	while frames < 60 * 240 and not get_first_node_in_group("message").visible:
		steer()
		await physics_frame
		frames += 1
	note("played")
	quit()


## Towards the nearest cheese, or home, by a way that keeps clear of the cats.
func steer() -> void:
	var mouse: Node3D = get_first_node_in_group("player")
	var cats: Array = current_scene.get_children().filter(func(n: Node) -> bool: return n.name.begins_with("Cat"))
	var walls := {}
	for wall: Node3D in get_nodes_in_group("wall"):
		walls[cell(wall.global_position)] = true
	var goals := {}
	for cheese: Node3D in get_nodes_in_group("cheese"):
		goals[cell(cheese.global_position)] = true
	if goals.is_empty():
		goals[Vector2i(9, 1)] = true
	var start := cell(mouse.global_position)
	var cost := {start: 0.0}
	var from := {}
	var open: Array[Vector2i] = [start]
	var goal := start
	while open:
		open.sort_custom(func(a: Vector2i, b: Vector2i) -> bool: return cost[a] < cost[b])
		var here: Vector2i = open.pop_front()
		if goals.has(here):
			goal = here
			break
		for way: Vector2i in [Vector2i.UP, Vector2i.DOWN, Vector2i.LEFT, Vector2i.RIGHT]:
			var next := here + way
			if walls.has(next) or next.y < 1:
				continue
			var danger := 0.0
			for cat: Node3D in cats:
				danger += 60.0 / pow(maxf(0.3, Vector2(next).distance_to(Vector2(cat.position.x, -cat.position.z))), 2.5)
			var total: float = cost[here] + 1 + danger
			if total < cost.get(next, INF):
				cost[next] = total
				from[next] = here
				if not open.has(next):
					open.append(next)
	while from.has(goal) and from[goal] != start:
		goal = from[goal]
	var way := Vector2(goal) - Vector2(mouse.position.x, -mouse.position.z)
	hold("right", way.x > 0.12)
	hold("left", way.x < -0.12)
	hold("forward", way.y > 0.12)
	hold("back", way.y < -0.12)
	hold("jump", cats.any(func(c: Node3D) -> bool: return c.position.distance_to(mouse.position) < 2.0))


func hold(action: String, on: bool) -> void:
	if on and not Input.is_action_pressed(action):
		Input.action_press(action)
	elif not on and Input.is_action_pressed(action):
		Input.action_release(action)
