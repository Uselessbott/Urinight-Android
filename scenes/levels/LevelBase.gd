extends Node2D
class_name Level

var salt
var disps
var pressure
var cap
var next
var score = 0
onready var ui = $UI
onready var go = $UI/Go
onready var stop = $UI/Stop
onready var chr = $Char
onready var spawnpiss = $PissSpawner
onready var toilet = $Toilet/Inside

func _ready():
	$UI/Concentration.text = tr('Concentration') + ': ' + str(salt)
	$UI/Disposition.text = tr('Disposition') + ': ' + str(disps)
	$UI/Pressure.text = tr('Pressure') + ': ' + str(pressure)
	
	toilet.connect("body_entered", self, "_pee_entered")

func _pee_entered(body):
	if body.get_groups().has('pee'):
		$ToiletSFX.pitch_scale = rand_range(0.8, 1.2)
		$ToiletSFX.play()
		score += 1
		body.queue_free()
		if score >= cap:
			ui.win()

func _input(event):
	if event.is_action_pressed("ui_accept"):
		switch_pee()

func switch_pee():
	if ui.won:
		return
	if spawnpiss.peeing:
		go.show()
		stop.hide()
		chr.active = true
		spawnpiss.stop_pee()
		ui.timepause = false
	else:
		stop.show()
		go.hide()
		ui.timepause = true
		chr.active = false
		spawnpiss.global_position = chr.place
		for pee in get_tree().get_nodes_in_group('pee'):
			pee.queue_free()
		score = 0
		spawnpiss.start_pee(chr.angle, chr.force)
