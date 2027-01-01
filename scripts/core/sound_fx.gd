extends Node

## Lightweight procedural cozy ASMR sound effects synthesizer (zero external audio asset dependencies).

const SAMPLE_RATE := 22050
var _players: Array[AudioStreamPlayer] = []
var _next_player: int = 0
var _cache: Dictionary = {}


func _ready() -> void:
	for i in range(8):
		var p := AudioStreamPlayer.new()
		p.bus = &"Master"
		p.volume_db = -6.0
		add_child(p)
		_players.append(p)
	_build_presets()


func _build_presets() -> void:
	_cache["pick_mission"] = _synth_tone(587.33, 880.0, 0.11, 0.42, "sine")
	_cache["pick_bank"] = _synth_tone(392.0, 329.63, 0.12, 0.35, "triangle")
	_cache["blocked"] = _synth_tone(145.0, 95.0, 0.10, 0.40, "triangle")
	_cache["overflow"] = _synth_tone(311.13, 277.18, 0.18, 0.32, "sine")
	_cache["box_complete"] = _synth_chord([523.25, 659.25, 783.99, 1046.5], 0.36, 0.35)
	_cache["scene_clear"] = _synth_chord([523.25, 659.25, 783.99, 987.77, 1318.5], 0.65, 0.38)
	_cache["ui_tap"] = _synth_tone(520.0, 620.0, 0.055, 0.22, "sine")


func play(sfx_name: String, pitch_scale: float = 1.0) -> void:
	if not SaveManager.get_setting("sfx_enabled", true):
		return
	if not _cache.has(sfx_name):
		return
	if _players.is_empty():
		return
	var p: AudioStreamPlayer = _players[_next_player]
	_next_player = (_next_player + 1) % _players.size()
	p.stream = _cache[sfx_name]
	p.pitch_scale = pitch_scale
	p.play()


func play_flush_note(chain_step: int) -> void:
	# Cozy pentatonic marimba climb on bank auto-flush!
	var ratios: Array[float] = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0]
	var pitch: float = ratios[chain_step % ratios.size()] * (1.0 + 0.12 * int(chain_step / ratios.size()))
	play("pick_mission", minf(pitch, 2.4))


func vibrate(ms: int = 12) -> void:
	if SaveManager.get_setting("haptics_enabled", true):
		if OS.has_feature("mobile"):
			Input.vibrate_handheld(ms)


func _synth_tone(freq_start: float, freq_end: float, duration: float, amp: float, wave: String) -> AudioStreamWAV:
	var count: int = int(SAMPLE_RATE * duration)
	var bytes := PackedByteArray()
	bytes.resize(count * 2)
	var phase: float = 0.0
	for i in range(count):
		var t: float = float(i) / float(maxi(1, count - 1))
		var freq: float = lerpf(freq_start, freq_end, t)
		phase += TAU * freq / float(SAMPLE_RATE)
		var env: float = sin(minf(1.0, t * 12.0) * PI * 0.5) * pow(1.0 - t, 2.1)
		var raw: float = 0.0
		if wave == "triangle":
			raw = (2.0 / PI) * asin(sin(phase))
		else:
			raw = sin(phase) + 0.2 * sin(phase * 2.0)
		var sample: int = clampi(int(raw * env * amp * 32767.0), -32767, 32767)
		bytes.encode_s16(i * 2, sample)

	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = bytes
	return wav


func _synth_chord(freqs: Array, duration: float, amp: float) -> AudioStreamWAV:
	var count: int = int(SAMPLE_RATE * duration)
	var bytes := PackedByteArray()
	bytes.resize(count * 2)
	var inv_n: float = 1.0 / float(maxi(1, freqs.size()))
	for i in range(count):
		var t: float = float(i) / float(maxi(1, count - 1))
		var total: float = 0.0
		for fi in range(freqs.size()):
			var onset: float = float(fi) * 0.045
			var lt: float = (t * duration) - onset
			if lt <= 0.0:
				continue
			var norm_lt: float = clampf(lt / maxf(0.05, duration - onset), 0.0, 1.0)
			var env: float = minf(1.0, lt * 60.0) * pow(1.0 - norm_lt, 1.8)
			total += sin(TAU * float(freqs[fi]) * lt) * env
		var sample: int = clampi(int(total * inv_n * amp * 1.6 * 32767.0), -32767, 32767)
		bytes.encode_s16(i * 2, sample)

	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = bytes
	return wav
