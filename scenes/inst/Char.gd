extends Node2D

onready var legs = $Placement
onready var body = $Placement/Angle
onready var forcearea = $Placement/Angle/Force
onready var forcecol = $Placement/Angle/Force/Col
onready var arrow = $Placement/Angle/Force/Arrow
onready var middle = $Placement/Angle/Force/Arrow/Middle
var on_place = false
var on_angle = false
var on_force = false
var queue = [[], [], []]
var pressed = false
var active = true

var place = Vector2(0, 0)
var angle = 0
var force = 0

func _physics_process(_delta):
	place = legs.global_position
	angle = body.rotation_degrees
	force = arrow.scale.x * 300
	
	if active:
		arrow.show()
	else:
		arrow.hide()
	
	if not pressed or not active:
		return
	
	var mouse = get_global_mouse_position()
	
	if on_angle:
		body.look_at(mouse)
		body.rotate(deg2rad(90))
		return
	if on_force:
		forcecol.global_position = middle.global_position
		var extents = forcecol.global_position.distance_to(mouse)
		forcecol.shape.extents = Vector2(extents, 30)
		arrow.scale.x = arrow.global_position.distance_to(mouse) / 330

func check_mouse_position():
	var inter = get_world_2d().direct_space_state.intersect_point(
			get_global_mouse_position(), 32, [], 0x7FFFFFFF, false, true)

	on_angle = false
	on_force = false

	for result in inter:
		if result.collider == forcearea:
			on_force = true
			return
		elif result.collider == body:
			on_angle = true

func _input(event):
	if event.is_action_pressed("click"):
		check_mouse_position()
		pressed = true
	
	if event.is_action_released("click"):
		for item in queue[0]:
			on_angle = item
		for item in queue[1]:
			on_force = item
		queue = [[], []]
		
		pressed = false

func _on_Angle_mouse_entered():
	if pressed:
		queue[0].append(true)
		return
	on_angle = true

func _on_Angle_mouse_exited():
	if pressed:
		queue[0].append(false)
		return
	on_angle = false

func _on_Force_mouse_entered():
	if pressed:
		queue[1].append(true)
		return
	on_force = true

func _on_Force_mouse_exited():
	if pressed:
		queue[1].append(false)
		return
	on_force = false
