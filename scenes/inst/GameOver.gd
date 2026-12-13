extends Control

func _on_Reset_pressed():
	Global.lives = 3
	var _err = get_tree().change_scene("res://scenes/levels/Level1.tscn")
