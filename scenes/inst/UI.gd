extends CanvasLayer

const gameovers = [
	"YOU'VE WET YOURSELF",
	'YOU PEED YOUR PANTS',
	'YOU PEED YOURSELF',
	'YOU SOAKED YOUR PANTS',
	'GOODBYE UNDERWEAR',
	'YOU JUST HAD TO GO',
	'YOUR BLADDER EXPLODED',
	'YOU DIED OF BLADDER FLOOD',
	'OOPS',
	'OH NO'
   ]

onready var level = get_parent()
var timepause = false
var won = false

func _ready():
	$Go.show()
	$Stop.hide()
	$Gameover.hide()
	$Lives.text = tr('Lives') + ': ' + str(Global.lives)
	$Patience.max_value = 30
	$Patience.value = 30

func game_over():
	$SFX.stream = load("res://sfx/BassDrop.wav")
	$SFX.play()
	timepause = true
	$Gameover/Label.text = gameovers[round(rand_range(0, 9))]
	Global.lives -= 1
	$Lives.text = tr('Lives') + ': ' + str(Global.lives)
	$Gameover.show()

func win():
	$SFX.stream = load("res://sfx/Win.wav")
	$SFX.play()
	won = true
	timepause = true
	$Gameover/Label.text = 'YOU DID IT'
	$Gameover/Restart.text = 'Click for next level'
	$Gameover.show()

func _on_Timer_timeout():
	if timepause:
		return
	$Patience.value -= 1
	if $Patience.value <= 0:
		game_over()

func _on_Restart_pressed():
	if won:
		var _err = get_tree().change_scene(get_parent().next)
		return
	if Global.lives > 0:
		var _err = get_tree().reload_current_scene()
	else:
		var _err = get_tree().change_scene("res://scenes/inst/GameOver.tscn")

func _on_GoStop_pressed():
	level.switch_pee()
