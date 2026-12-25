"""Small, aligned dialogue set. Run from project root, leaving candidate02 untouched."""
import json
import random
from pathlib import Path
from build_data import TRANSLATE, VOICE

ROOT = Path("backups/v4")
DATA = ROOT / "dialogue-data"
# Each situation belongs to one split across all languages and tasks.
TRAIN = """Mỗi thùng chứa tối đa 6 chai.|Each crate holds at most 6 bottles.|每箱最多装6瓶。|箱一つにつき最大6本です。|상자 하나당 최대 6병입니다.
Em gái tôi vẫn chưa ăn tối.|My younger sister hasn't had dinner yet.|我妹妹还没吃晚饭。|妹はまだ夕食を食べていない。|여동생은 아직 저녁을 먹지 않았어요.
Chị ơi, đừng nói với mẹ!|Sis, don't tell Mom!|姐姐，别告诉妈妈！|お姉ちゃん、お母さんには言わないで！|언니, 엄마한테 말하지 마!
Chuyến phà khởi hành lúc 06:40, không phải 06:14.|The ferry leaves at 06:40, not 06:14.|渡轮06:40开，不是06:14。|フェリーの出発は06:14ではなく06:40です。|여객선은 06:14가 아니라 06:40에 출발합니다.
Chuông không reo lúc nửa đêm.|The bell did not ring at midnight.|午夜时钟声没有响起。|真夜中に鐘は鳴らなかった。|한밤중에 종은 울리지 않았다.
Chỉ có 3 trong số 8 bức thư được gửi đi.|Only 3 of the 8 letters were sent.|8封信中只寄出了3封。|8通の手紙のうち、送ったのは3通だけだ。|편지 8통 중 3통만 보냈다.
Đây là ô của cô ấy, không phải của tôi.|This is her umbrella, not mine.|这是她的伞，不是我的。|これは私の傘ではなく彼女の傘です。|이건 제 우산이 아니라 그녀의 우산이에요.
Đừng xuống xe cho đến khi xe dừng hẳn.|Do not get off until the vehicle stops completely.|车没停稳之前不要下车。|車が完全に止まるまで降りないでください。|차가 완전히 멈출 때까지 내리지 마세요.
Thưa thầy, em vẫn chưa hiểu câu hỏi này.|Teacher, I still don't understand this question.|老师，我还是不明白这个问题。|先生、この質問がまだ分かりません。|선생님, 아직 이 질문을 이해하지 못했어요.
Hãy trả lại cuốn sổ cho chủ của nó.|Return the notebook to its owner.|请把笔记本还给失主。|ノートを持ち主に返してください。|공책을 주인에게 돌려주세요.
Mỗi người chỉ được mang một túi.|Each person may bring only one bag.|每人只能带一个包。|お一人様につきバッグは一つまでです。|한 사람당 가방 하나만 가져올 수 있습니다.
Cạch!|Click!|咔哒！|カチッ！|딸깍!"""
VALID = """Mỗi kiện hàng không được vượt quá 12 kg.|Each parcel must not exceed 12 kg.|每件包裹不得超过12公斤。|荷物1個につき12キロを超えてはいけません。|소포 한 개당 12킬로그램을 넘으면 안 됩니다.
Buổi diễn bắt đầu lúc 19:30, không phải 19:03.|The show starts at 19:30, not 19:03.|演出19:30开始，不是19:03。|開演は19:03ではなく19:30です。|공연은 19:03이 아니라 19:30에 시작합니다.
Bố ơi, đừng quên lời hứa với con nhé.|Dad, don't forget your promise to me.|爸爸，别忘了你对我的承诺。|お父さん、私との約束を忘れないでね。|아빠, 나랑 한 약속 잊지 마세요.
Chỉ còn một chỗ trống.|Only one seat is left.|只剩一个空位了。|空席はあと一つだけです。|빈자리는 하나만 남았어요."""
STYLE = {"calm": (0.98,360,"none"), "tense": (1.09,210,"inhale"), "whisper": (0.88,480,"none")}


def row(task, system, source, target):
    return {"task":task, "messages":[{"role":role,"content":text} for role,text in
            zip(("system","user","assistant"), (system,source,target))]}


def examples(table):
    rows = []
    for i, line in enumerate(table.splitlines()):
        vi, *sources = line.split("|")
        assert len(sources) == 4
        for source in sources:
            rows.append(row("translate", TRANSLATE, source, vi))
        if vi.endswith("!"):
            continue
        # Multilingual voice planning preserves source script, including punctuation.
        for text in [vi, sources[2 + i % 2]]:
            name = "Lan" if text == vi else ("美咲" if i % 2 == 0 else "지민")
            emotion = "tense" if i == 7 else "calm"
            speed, pause, cue = STYLE[emotion]
            segment = dict(speaker=name, emotion=emotion, speed=speed, pause_ms=pause,
                           breath_cue=cue, text=text)
            rows.append(row("voice", VOICE, name+" | "+text,
                            json.dumps({"segments":[segment]},ensure_ascii=False,separators=(",",":"))))
    return rows


def dialogue(first, second):
    parts = []
    for line, emotion in [(first, "whisper"), (second, "tense")]:
        name, text = line.split(" | ")
        speed, pause, cue = STYLE[emotion]
        parts.append(dict(speaker=name, emotion=emotion, speed=speed, pause_ms=pause,
                          breath_cue=cue, text=text))
    return row("voice", VOICE, first+"\n"+second,
               json.dumps({"segments":parts},ensure_ascii=False,separators=(",",":")))


def dataset():
    def replay(split, count):
        rows = map(json.loads, (ROOT/(split+".jsonl")).read_text(encoding="utf8").splitlines())
        return [r for r in rows if r["task"] == "tags"][:count]
    train = examples(TRAIN) + replay("train", 12)
    train.extend([
        dialogue("An | Suỵt, có ai ngoài cửa.", "Vũ | Chạy mau!"),
        dialogue("葵 | しっ、誰かいるよ。", "蓮 | 早く逃げて！"),
        dialogue("유나 | 쉿, 조용히 해.", "지호 | 위험해!"),
        dialogue("林 | 嘘，别出声。", "梅 | 快跑！"),
    ])
    valid = examples(VALID) + replay("valid", 8)
    valid.append(dialogue("凛 | 小さな声で話して。", "空 | 危ない、伏せて！"))
    random.Random(42).shuffle(train)
    return train, valid


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    for name, rows in zip(("train","valid"), dataset()):
        with (DATA/(name+".jsonl")).open("x", encoding="utf8") as f:
            for r in rows:
                print(json.dumps(r,ensure_ascii=False),file=f)
        print(name, len(rows))
