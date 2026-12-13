extends Node2D

const PEE = preload("res://scenes/inst/Piss.tscn")

onready var level = get_parent()
var peeing = false
var angle = 0
var force = 0
var spawned = 0

func start_pee(ngl, frc):
	spawned = 0
	angle = ngl
	force = frc
	
	peeing = true
	$Timer.start()

func stop_pee():
	peeing = false
	$Timer.stop()

func droplet():
	if spawned >= level.cap:
		return
	$SFX.pitch_scale = rand_range(0.8, 1.2)
	$SFX.play()
	var drop = PEE.instance()
	drop.salt = level.salt
	drop.disps = level.disps
	drop.pressure = level.pressure
	drop.angle = angle
	drop.force = force
	drop.global_position = global_position
	level.add_child(drop)
	spawned += 1
