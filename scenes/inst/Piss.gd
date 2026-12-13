extends RigidBody2D

var angle = -40
var force = 100
var salt = 1
var disps = 1
var pressure = 10

func _ready():
	randomize()
	gravity_scale = salt
	var dir = polar2cartesian(force * disps,
			deg2rad(angle + rand_range(-pressure, pressure)))
	apply_central_impulse(dir)
