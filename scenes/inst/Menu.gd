extends Control

var langs = [
	["en", "English"],
	["pt", "Português"],
]
var lang_idx = 0

func _ready():
	lang_idx = 0
	for lang in langs:
		if lang[0] in TranslationServer.get_locale():
			$Language.text = lang[1]
			break
		lang_idx += 1
	

func _on_Play_pressed():
	$Tutorial.show()
	$Play.hide()

func _on_Play2_pressed():
	var _err = get_tree().change_scene("res://scenes/levels/Level1.tscn")


func _on_Language_pressed():
	lang_idx = (lang_idx + 1) % len(langs)
	$Language.text = langs[lang_idx][1]
	TranslationServer.set_locale(langs[lang_idx][0])
