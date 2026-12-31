# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

# Helpers for the GDScript that Recipe writes: list access that cannot stop the game, input, moving and path finding. Written by
# hand. `recipe build` puts a copy next to the generated files; do not edit the copy.
extends RefCounted

## Goes up when generated code needs a newer prelude.
const VERSION := 2
## Two directions are "the same way" up to this many degrees apart. A little over 45, because vectors are not exact.
const SAME_WAY := 45.001

## For tests and tools: called with (kind, text, node) for every line written and every problem.
static var on_message := Callable()
## For tests: a clock of their own. Below 0: the real one.
static var clock := -1.0


## The way go_to is following, kept between frames so the path is not searched again every time.
class Walk:
	var points: PackedVector3Array = []
	var goal := Vector3.ZERO
	var next_search := -1.0
	var straight := false


# ---------------------------------------------------------------- messages

static func write(text: String) -> void:
	if on_message.is_valid():
		on_message.call("log", text, "")
	else:
		print(text)


## Something went wrong in a way the game survives. Names the node, so the editor can find it.
static func problem(text: String, node: String) -> void:
	if on_message.is_valid():
		on_message.call("problem", text, node)
	else:
		push_error("%s [%s]" % [text, node])


# ---------------------------------------------------------------- actors

## The 3D node a script belongs to: the node it is on, or the nearest one above it.
static func actor_of(script: Node) -> Node3D:
	var node := script
	while node and not node is Node3D:
		node = node.get_parent()
	if not node:
		push_error("%s has to be on a 3D node, or be a child of one." % script.name)
		script.set_physics_process(false)
	return node as Node3D


## Is there still an actor here? One that was removed counts as none.
static func alive(actor: Variant) -> bool:
	return is_instance_valid(actor) and not (actor as Node).is_queued_for_deletion()


static func live(actor: Variant) -> Node3D:
	return actor if alive(actor) else null


static func same(a: Variant, b: Variant) -> bool:
	return live(a) == live(b)


static func exists(actor: Variant, node: String) -> bool:
	if alive(actor):
		return true
	problem("This actor no longer exists.", node)
	return false


static func pos(actor: Variant, node: String) -> Vector3:
	return actor.global_position if exists(actor, node) else Vector3.ZERO


static func forward(actor: Variant, node := "") -> Vector3:
	return -actor.global_basis.z.normalized() if exists(actor, node) else Vector3.ZERO


static func name_of(actor: Variant, node: String) -> String:
	return String(actor.name) if exists(actor, node) else ""


static func has_tag(actor: Variant, tag: String, node: String) -> bool:
	return exists(actor, node) and actor.is_in_group(tag)


static func destroy(actor: Node3D) -> void:
	if alive(actor):
		actor.queue_free()


## On the text object of an actor: the actor itself, or something inside it. One without gets a text above it.
static func set_text(actor: Node3D, text: String) -> void:
	if not alive(actor):
		return
	var label := actor as Label3D
	if not label:
		var inside := actor.find_children("*", "Label3D", true, false)
		if inside:
			label = inside[0]
	if not label:
		label = Label3D.new()
		label.position = Vector3.UP * 1.2
		label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		label.font_size = 64
		actor.add_child(label)
	label.text = text


static func set_visible(actor: Node3D, on: bool) -> void:
	if alive(actor):
		actor.visible = on


## At the end of the frame, so that the scripts can finish what they are doing.
static func restart_level(script: Node) -> void:
	if on_message.is_valid():
		on_message.call("restart", "", "")
	else:
		script.get_tree().reload_current_scene.call_deferred()


static func find_all(script: Node, tag: String) -> Array[Node3D]:
	var out: Array[Node3D] = []
	for node in script.get_tree().get_nodes_in_group(tag):
		if node is Node3D and alive(node):
			out.append(node)
	return out


static func find(script: Node, tag: String) -> Node3D:
	for node in script.get_tree().get_nodes_in_group(tag):
		if node is Node3D and alive(node):
			return node
	return null


# ---------------------------------------------------------------- events

## Connects a handler to an event of every node with that script, also of nodes that come later.
static func hear(listener: Node, script: String, event: String, handler: Callable) -> void:
	var group := "recipe:" + script
	var linked := {}
	var link := func(node: Node) -> void:
		if node.is_in_group(group) and node.has_signal(event) and not linked.has(node.get_instance_id()):
			linked[node.get_instance_id()] = true
			node.connect(event, handler.bind(actor_of(node)))
	var start := func() -> void:
		for node in listener.get_tree().get_nodes_in_group(group):
			link.call(node)
		listener.get_tree().node_added.connect(link)
	start.call()
	# Also right when the listener is moved to another parent.
	listener.tree_entered.connect(start)
	listener.tree_exiting.connect(func() -> void: listener.get_tree().node_added.disconnect(link))


## Calls `begin` when another actor touches this one, and `end` when the last touch is over.
static func touch(me: Node3D, begin: Callable, end: Callable) -> void:
	if not me:
		return
	var sensor: Node = me
	if not me is Area3D:
		var areas := me.find_children("*", "Area3D", true, false)
		if not areas.is_empty():
			sensor = areas[0]
		elif me is RigidBody3D:
			(me as RigidBody3D).contact_monitor = true
			(me as RigidBody3D).max_contacts_reported = maxi(8, (me as RigidBody3D).max_contacts_reported)
		else:
			push_warning("%s needs an Area3D as a child to notice when something touches it." % me.name)
			return
	var touching := {}
	var enter := func(node: Node) -> void:
		var other := _owner_of(node)
		if other and other != me:
			touching[other] = touching.get(other, 0) + 1
			if touching[other] == 1 and begin.is_valid():
				begin.call(other)
	var leave := func(node: Node) -> void:
		var other := _owner_of(node)
		if other and touching.has(other):
			touching[other] -= 1
			if touching[other] == 0:
				touching.erase(other)
				if end.is_valid():
					end.call(other)
	sensor.connect("body_entered", enter)
	sensor.connect("body_exited", leave)
	if sensor is Area3D:
		(sensor as Area3D).area_entered.connect(enter)
		(sensor as Area3D).area_exited.connect(leave)


## An area that is part of a body stands for that body.
static func _owner_of(node: Node) -> Node3D:
	if node is Area3D:
		var up := node.get_parent()
		while up:
			if up is PhysicsBody3D:
				return up
			up = up.get_parent()
	return node as Node3D


# ---------------------------------------------------------------- values as text

## At most 3 decimals, no trailing zeros: the same in every engine. `values` and `keys` are the enums inside a list or dictionary.
static func show(value: Variant, values: Variant = null, keys_: Variant = null) -> String:
	match typeof(value):
		TYPE_NIL:
			return "none"
		TYPE_FLOAT:
			var rounded := signf(value) * floorf(absf(value) * 1000.0 + 0.5) / 1000.0
			var text := "%.3f" % rounded
			text = text.rstrip("0").rstrip(".")
			return "0" if text == "-0" else text
		TYPE_INT:
			return str(value) if values == null else _name_of_item(str(values.find_key(value)))
		TYPE_VECTOR2:
			return "(%s, %s)" % [show(value.x), show(value.y)]
		TYPE_VECTOR3:
			return "(%s, %s, %s)" % [show(value.x), show(value.y), show(value.z)]
		TYPE_OBJECT:
			return String(value.name) if alive(value) else "none"
		TYPE_ARRAY:
			var items: Array[String] = []
			for item in value:
				items.append(show(item, values))
			return "list(%s)" % ", ".join(items)
		TYPE_DICTIONARY:
			var entries: Array[String] = []
			for key in value:
				entries.append("%s: %s" % [show(key, keys_), show(value[key], values)])
			return "dictionary(%s)" % ", ".join(entries)
	return str(value)


## An item called `pass` had to become `pass_` in GDScript.
static func _name_of_item(item: String) -> String:
	const WORDS := " and as assert await break breakpoint class class_name const continue elif else enum extends false for func if in is namespace not null or pass preload return self signal static super trait true var void while yield "
	return item.left(-1) if item.ends_with("_") and WORDS.contains(" %s " % item.rstrip("_")) else item


## Capitals count, and every text contains the empty one.
static func contains(text: String, part: String) -> bool:
	return part.is_empty() or text.contains(part)


# ---------------------------------------------------------------- something or nothing

static func or_else(value: Variant, otherwise: Variant) -> Variant:
	if typeof(value) == TYPE_OBJECT:
		return value if alive(value) else otherwise
	return otherwise if value == null else value


static func or_work_out(value: Variant, otherwise: Callable) -> Variant:
	if typeof(value) == TYPE_OBJECT:
		return value if alive(value) else otherwise.call()
	return otherwise.call() if value == null else value


static func to_float(value: Variant) -> Variant:
	return null if value == null else float(value)


## Reads a variable now. Without this, Godot looks at it when the whole line is worked out, after everything else in the line.
static func now(value: Variant) -> Variant:
	return value


## object.method(inputs), with the object worked out first.
static func call_on(object: Variant, method: StringName, inputs: Array) -> Variant:
	return Callable.create(object, method).callv(inputs)


static func copy(value: Variant) -> Variant:
	return value.duplicate(true) if value is Array or value is Dictionary else value


# ---------------------------------------------------------------- lists and dictionaries

## Is there an item at this position? `first` is where the list starts counting: 1, or 0 for an array.
static func inside(items: Array, position: int, first: int, node: String) -> bool:
	if position >= first and position < items.size() + first:
		return true
	problem("There is no item %d in this list, which has %d." % [position, items.size()], node)
	return false


## Reads an item. Outside the list it reports the problem and gives the empty value, so the game goes on.
static func at(items: Array, position: int, first: int, node: String, empty: Variant = null) -> Variant:
	if not inside(items, position, first, node):
		match items.get_typed_builtin():
			TYPE_NIL, TYPE_OBJECT, TYPE_ARRAY, TYPE_DICTIONARY:
				return empty
			TYPE_STRING:
				return ""
		return type_convert(null, items.get_typed_builtin())
	var item: Variant = items[position - first]
	return live(item) if typeof(item) == TYPE_OBJECT else item


static func last(items: Array, node: String, empty: Variant = null) -> Variant:
	return at(items, items.size(), 1, node, empty)


static func pick(items: Array, node: String, empty: Variant = null) -> Variant:
	return at(items, randi_range(1, items.size()) if items.size() > 0 else 1, 1, node, empty)


static func find_item(items: Array, item: Variant, first: int) -> Variant:
	for index in items.size():
		if same(items[index], item) if typeof(item) == TYPE_OBJECT else items[index] == item:
			return index + first
	return null


static func has(items: Array, item: Variant) -> bool:
	return find_item(items, item, 0) != null


static func insert(items: Array, item: Variant, position: int, first: int, node: String) -> void:
	if position == items.size() + first or inside(items, position, first, node):
		items.insert(position - first, item)


static func remove(items: Array, item: Variant) -> void:
	var index: Variant = find_item(items, item, 0)
	if index != null:
		items.remove_at(index)


static func remove_at(items: Array, position: int, first: int, node: String) -> void:
	if inside(items, position, first, node):
		items.remove_at(position - first)


static func keys(entries: Dictionary) -> Array:
	var out := Array([], entries.get_typed_key_builtin(), entries.get_typed_key_class_name(), entries.get_typed_key_script())
	out.assign(entries.keys())
	return out


static func values(entries: Dictionary) -> Array:
	var out := Array([], entries.get_typed_value_builtin(), entries.get_typed_value_class_name(), entries.get_typed_value_script())
	out.assign(entries.values())
	return out


# ---------------------------------------------------------------- numbers

static func divide(a: float, b: float, node: String) -> float:
	if b != 0.0:
		return a / b
	problem("Divided by zero. The result is 0.", node)
	return 0.0


## The same for vectors. They have fewer digits than other numbers, so a very small one can be 0 to them.
static func div(a: Variant, b: float, node: String) -> Variant:
	if b != 0.0:
		var out: Variant = a / b
		return out if out.is_finite() else a * 0.0
	problem("Divided by zero. The result is 0.", node)
	return a * 0.0


## The rest takes the sign of the divisor, so -1 % 4 is 3 and counting backwards wraps around.
static func mod(a: int, b: int, node: String) -> int:
	if b != 0:
		return posmod(a, b)
	problem("Divided by zero. The result is 0.", node)
	return 0


static func fmod(a: float, b: float, node: String) -> float:
	if b != 0.0:
		return fposmod(a, b)
	problem("Divided by zero. The result is 0.", node)
	return 0.0


## How often `for i in first to last step step` runs.
static func rounds(first: float, last_: float, step: float, node: String) -> int:
	if step == 0.0:
		problem("A step of 0 would never finish, so the loop was skipped.", node)
		return 0
	return maxi(0, floori((last_ - first) / step + 1e-9) + 1)


## Stops a while loop that would freeze the game.
static func too_long(count: int, node: String) -> bool:
	if count <= 1000000:
		return false
	problem("This loop ran 1000000 times, so it was stopped.", node)
	return true


static func rand_int(low: int, high: int) -> int:
	return low if high <= low else randi_range(low, high)


static func chance(p: float) -> bool:
	return p >= 1.0 or (p > 0.0 and randf() < p)


# ---------------------------------------------------------------- vectors

static func angle_between(a: Variant, b: Variant) -> float:
	var lengths: float = a.length() * b.length()
	return rad_to_deg(acos(clampf(a.dot(b) / lengths, -1.0, 1.0))) if lengths > 0.0 else 0.0


## How far to go towards the goal in this time: the same at any frame rate.
static func ease_amount(speed: float, time_: float) -> float:
	return 1.0 - exp(-speed * time_)


# Godot: X right, Y up, -Z forward.
static func flat(v: Vector3) -> Vector3:
	return Vector3(v.x, 0.0, v.z)


static func from_ground(v: Vector2) -> Vector3:
	return Vector3(v.x, 0.0, -v.y)


static func to_ground(v: Vector3) -> Vector2:
	return Vector2(v.x, -v.z)


# ---------------------------------------------------------------- time and input

static func time() -> float:
	return clock if clock >= 0.0 else float(Engine.get_physics_frames()) / Engine.physics_ticks_per_second


static func frame_time(script: Node) -> float:
	return script.get_physics_process_delta_time()


## Gives the usual keys to actions that are not in Project Settings > Input Map.
static func need_actions(names: Array[String]) -> void:
	var usual := {
		"left": [KEY_A, KEY_LEFT, JOY_BUTTON_DPAD_LEFT, JOY_AXIS_LEFT_X, -1.0], "right": [KEY_D, KEY_RIGHT, JOY_BUTTON_DPAD_RIGHT, JOY_AXIS_LEFT_X, 1.0],
		"forward": [KEY_W, KEY_UP, JOY_BUTTON_DPAD_UP, JOY_AXIS_LEFT_Y, -1.0], "back": [KEY_S, KEY_DOWN, JOY_BUTTON_DPAD_DOWN, JOY_AXIS_LEFT_Y, 1.0],
		"jump": [KEY_SPACE, KEY_NONE, JOY_BUTTON_A], "fire": [KEY_NONE, KEY_NONE, JOY_BUTTON_X],
	}
	for action in names:
		if InputMap.has_action(action):
			continue
		InputMap.add_action(action)
		if not usual.has(action):
			push_warning("There is no input action \"%s\". Add it in Project Settings > Input Map." % action)
			continue
		for key: Key in usual[action].slice(0, 2):
			if key != KEY_NONE:
				var press := InputEventKey.new()
				press.physical_keycode = key
				InputMap.action_add_event(action, press)
		var button := InputEventJoypadButton.new()
		button.button_index = usual[action][2]
		InputMap.action_add_event(action, button)
		if usual[action].size() > 3:
			var stick := InputEventJoypadMotion.new()
			stick.axis = usual[action][3]
			stick.axis_value = usual[action][4]
			InputMap.action_add_event(action, stick)
		if action == "fire":
			var click := InputEventMouseButton.new()
			click.button_index = MOUSE_BUTTON_LEFT
			InputMap.action_add_event(action, click)


static func pressed(action: String) -> bool:
	return Input.is_action_just_pressed(action)


static func released(action: String) -> bool:
	return Input.is_action_just_released(action)


static func axis(minus: String, plus: String) -> float:
	return (1.0 if Input.is_action_pressed(plus) else 0.0) - (1.0 if Input.is_action_pressed(minus) else 0.0)


static func direction_from_keys(left: String, right: String, back: String, front: String) -> Vector2:
	return Vector2(axis(left, right), axis(back, front)).limit_length(1.0)


# ---------------------------------------------------------------- moving

## Stops at walls, and slides along them with what is left of the way.
static func move(me: Node3D, by: Vector3) -> void:
	if not alive(me):
		return
	if not me is PhysicsBody3D:
		me.global_position += by
		return
	var rest := by
	for attempt in 4:
		var hit := (me as PhysicsBody3D).move_and_collide(rest)
		if not hit:
			return
		rest = hit.get_remainder().slide(hit.get_normal())
		if rest.length() < 0.0001:
			return


static func look_at(me: Node3D, target: Vector3) -> void:
	if alive(me) and flat(target - me.global_position).length() > 0.0001:
		var size := me.scale
		me.global_basis = Basis.looking_at(flat(target - me.global_position))
		me.scale = size


static func distance_to(me: Node3D, target: Vector3) -> float:
	return flat(target - me.global_position).length() if alive(me) else 0.0


static func is_facing(me: Node3D, target: Vector3) -> bool:
	return alive(me) and angle_between(flat(forward(me)), flat(target - me.global_position)) <= SAME_WAY


static func go_toward(me: Node3D, target: Vector3, speed: float, time_: float) -> void:
	if alive(me):
		move(me, Vector3.ZERO.move_toward(flat(target - me.global_position), maxf(0.0, speed * time_)))


static func go_away_from(me: Node3D, target: Vector3, speed: float, time_: float) -> void:
	if alive(me):
		move(me, flat(me.global_position - target).normalized() * speed * time_)


static func walk_with_keys(me: Node3D, left: String, right: String, back: String, front: String, speed: float, time_: float) -> void:
	move(me, from_ground(direction_from_keys(left, right, back, front)) * speed * time_)


## The points from here to there on the navigation mesh, without the first. Without a mesh or a way: empty.
static func nav_path(me: Node3D, from: Vector3, goal: Vector3) -> Array[Vector3]:
	var out: Array[Vector3] = []
	var points := _search(me, from, goal)
	if points.size() > 1 and points[-1].distance_to(goal) < 1.0:
		out.assign(Array(points.slice(1)))
	return out


static func _search(me: Node3D, from: Vector3, goal: Vector3) -> PackedVector3Array:
	var map := me.get_world_3d().navigation_map
	if NavigationServer3D.map_get_iteration_id(map) == 0 or NavigationServer3D.map_get_regions(map).is_empty():
		return []
	return NavigationServer3D.map_get_path(map, from, goal, true)


## Walks around obstacles. The way is searched again when the goal moved or there was none, at most four times a second.
static func go_to(me: Node3D, walk: Walk, goal: Vector3, speed: float, time_: float) -> bool:
	if not alive(me):
		return false
	var now := time()
	if walk.next_search < 0.0 or (now >= walk.next_search and (walk.straight or walk.goal.distance_to(goal) > 0.01)):
		walk.goal = goal
		walk.next_search = now + 0.25
		walk.points = _search(me, me.global_position, goal).slice(1)
		# No navigation mesh in this level, or not ready yet: walk straight there.
		walk.straight = walk.points.is_empty()
		if walk.straight:
			walk.points = [goal]
	var left := speed * time_
	while left > 0.0 and not walk.points.is_empty():
		# Path points lie on the floor and an actor's position is its middle, so only the way along the ground counts.
		var way := flat(walk.points[0] - me.global_position)
		move(me, way.limit_length(left))
		if way.length() <= left:
			walk.points.remove_at(0)
		left -= way.length()
	var there := flat(goal - me.global_position).length() < 0.01
	if there:
		walk.next_search = -1.0
	return there


## The shortest way over a grid whose cells start at (1, 1), moving in 4 directions. Neighbours are tried in the order right,
## left, forward, back, so every engine finds the same one among equally short ways.
static func grid_path(from: Vector2, goal: Vector2, size: Vector2, walls: Array[Vector2]) -> Array[Vector2]:
	var out: Array[Vector2] = []
	var area := Rect2i(1, 1, roundi(size.x), roundi(size.y))
	var start := Vector2i(roundi(from.x), roundi(from.y))
	var end := Vector2i(roundi(goal.x), roundi(goal.y))
	if not area.has_point(start) or not area.has_point(end) or start == end:
		return out
	var came := {}
	for wall in walls:
		came[Vector2i(roundi(wall.x), roundi(wall.y))] = null
	if came.has(end):
		return out
	came[start] = start
	var queue: Array[Vector2i] = [start]
	var index := 0
	while index < queue.size() and not came.has(end):
		for step: Vector2i in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var next := queue[index] + step
			if area.has_point(next) and not came.has(next):
				came[next] = queue[index]
				queue.append(next)
		index += 1
	if not came.has(end):
		return out
	var cell := end
	while cell != start:
		out.push_front(Vector2(cell))
		cell = came[cell]
	return out
