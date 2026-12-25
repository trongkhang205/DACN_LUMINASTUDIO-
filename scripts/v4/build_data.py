"""Generate deterministic V4 training rows. Reserve entire templates for validation."""
from pathlib import Path
import random
import json
import collections

OUT = Path("backups/v4")
ROOT = Path("D:/MyLocalAIGateway/training_v3/dataset")
TRANSLATE = "Dịch sang tiếng Việt. Giữ nguyên nghĩa, quan hệ nhân vật và phủ định. Chỉ trả bản dịch."
VOICE = "Chia lời đọc thành JSON segments gồm speaker, emotion, speed, pause_ms, breath_cue, text. Giữ nguyên văn bản."
TAGS = "Tạo JSON prompt_en, negative_extra, scene_category cho Animagine XL từ cảnh đã cho. Dùng tag tiếng Anh."
# Each row has Vietnamese, English, Chinese, Japanese and Korean columns.
places = """cây cầu|the bridge|桥|橋|다리
ngọn hải đăng|the lighthouse|灯塔|灯台|등대
bến cảng|the harbor|港口|港|항구
ngôi đền|the temple|寺庙|寺院|사원
nhà ga|the station|车站|駅|역
thư viện|the library|图书馆|図書館|도서관
lâu đài|the castle|城堡|城|성
bệnh viện|the hospital|医院|病院|병원
khu rừng|the forest|森林|森|숲
ngôi làng|the village|村庄|村|마을
nhà kho|the warehouse|仓库|倉庫|창고
pháo đài|the fortress|要塞|要塞|요새
bưu điện|the post office|邮局|郵便局|우체국
nhà hát|the theater|剧院|劇場|극장
trường học|the school|学校|学校|학교
bảo tàng|the museum|博物馆|博物館|박물관
cung điện|the palace|王宫|王宮|왕궁
khách sạn|the hotel|酒店|ホテル|호텔
nhà máy|the factory|工厂|工場|공장
tòa tháp|the tower|高塔|塔|탑
nhà thờ|the church|教堂|教会|교회
chợ|the market|市场|市場|시장
sân bay|the airport|机场|空港|공항
đồn cảnh sát|the police station|警察局|警察署|경찰서
nhà hàng|the restaurant|餐厅|レストラン|식당
đường hầm|the tunnel|隧道|トンネル|터널
hầm trú ẩn|the shelter|避难所|避難所|대피소""".splitlines()
patterns = """Chưa có ai tới @.|Nobody has reached @ yet.|还没有人到达@。|まだ誰も@に到着していない。|아직 아무도 @에 도착하지 않았다.
Đừng đến gần @!|Do not go near @!|不要靠近@！|@に近づくな！|@에 가까이 가지 마!
Chúng ta phải quay lại @.|We must return to @.|我们必须回到@。|@に戻らなければならない。|우리는 @에 돌아가야 한다.
Tôi chưa bao giờ đến @.|I have never been to @.|我从没去过@。|@に行ったことがない。|나는 @에 가 본 적이 없다.
Sư phụ, người có biết đường đến @ không?|Master, do you know the way to @?|师父，您知道去@的路吗？|師匠、@への道をご存じですか？|스승님, @에 가는 길을 아십니까?
Đợi tôi ở @!|Wait for me at @!|在@等我！|@で待っていて！|@에서 기다려 줘!
Tại sao anh lại rời khỏi @?|Why did you leave @?|你为什么离开@？|なぜ@を離れたの？|왜 @에서 떠났어?
Cô ấy đang ở @.|She is at @.|她在@。|彼女は@にいる。|그녀는 @에 있다.
Không có ánh sáng nào phát ra từ @.|No light came from @.|@没有发出任何光。|@から光は全く見えなかった。|@에서 빛이 전혀 나오지 않았다.
Trước bình minh, chúng tôi đã rời khỏi @.|Before dawn, we left @.|天亮之前，我们离开了@。|夜明け前、私たちは@を離れた。|동트기 전에 우리는 @에서 떠났다.
Đừng quên lời hứa ở @.|Do not forget the promise at @.|别忘了在@许下的诺言。|@での約束を忘れないで。|@에서 한 약속을 잊지 마.
Em gái tôi đã biến mất gần @.|My younger sister vanished near @.|我妹妹在@附近失踪了。|妹は@の近くで姿を消した。|여동생은 @ 근처에서 사라졌다.
Anh ấy chưa quay lại @.|He has not returned to @ yet.|他还没回到@。|彼はまだ@に戻っていない。|그는 아직 @에 돌아오지 않았다.
Tôi không nghe thấy gì ở @ cả.|I heard nothing at @.|我在@什么也没听见。|@では何も聞こえなかった。|나는 @에서 아무것도 듣지 못했다.
Thưa thầy, con sẽ đợi ở @.|Master, I will wait at @.|师父，弟子会在@等候。|師匠、@でお待ちします。|스승님, @에서 기다리겠습니다.
Chỉ còn hai người ở @.|Only two people were left at @.|@只剩下两个人了。|@には二人しか残っていなかった。|@에는 두 사람만 남아 있었다.
Chúng tôi đã tìm thấy bản đồ ở @.|We found the map at @.|我们在@找到了地图。|私たちは@で地図を見つけた。|우리는 @에서 지도를 찾았다.
Tôi không biết ai đã cứu anh ấy ở @.|I do not know who saved him at @.|我不知道谁在@救了他。|@で誰が彼を救ったのか知らない。|누가 @에서 그를 구했는지 모른다.
Mẹ ơi, con đã tới @ rồi.|Mom, I've arrived at @.|妈妈，我已经到@了。|お母さん、もう@に着いたよ。|엄마, 벌써 @에 도착했어요.
Khi mưa tạnh, hãy tới @.|When the rain stops, go to @.|雨停后就去@吧。|雨がやんだら@に行って。|비가 그치면 @에 가.
Đêm qua tôi không đến @.|I did not go to @ last night.|昨晚我没去@。|昨夜は@に行かなかった。|어젯밤에는 @에 가지 않았다.""".splitlines()

def encode(item):
    return json.dumps(item, ensure_ascii=False, separators=(",", ":"))

def read(name):
    for line in (ROOT / name).read_text(encoding="utf-8-sig").splitlines():
        pair = json.loads(line)["messages"][1:]
        yield pair[0]["content"], json.loads(pair[1]["content"])

def build():
    splits = {"train": [], "valid": []}
    def add(task, system, prompt, answer, hold=False):
        splits["valid" if hold else "train"].append(dict(task=task, messages=[
            dict(role="system",content=system),dict(role="user",content=prompt),
            dict(role="assistant",content=answer if isinstance(answer,str) else encode(answer))]))
    for i,pattern in enumerate(patterns):
        for j,place in enumerate(places):
            hold = i == len(patterns)-1
            if (not hold and j>=25) or (hold and j<25):
                continue
            target,*sources = [a.replace("@",b) for a,b in zip(pattern.split("|"),place.split("|"))]
            for lang,source in enumerate(sources):
                if not hold and (i+j+lang)%4==0:
                    request=[dict(id="bubble_1",ocr_hint=source)]
                    response=[dict(id="bubble_1",original=source,translated=target)]
                    add("translate","Translate the dialogue bubbles into Vietnamese. Return only a JSON array matching input IDs.",encode(request),response)
                else:
                    add("translate",TRANSLATE,source,target,hold)
    # Keep only one translation for each original line. V3 arrays repeat the same lines.
    unique = {}
    for raw, translations in read("03_manga_context_translate.jsonl"):
        for inp,out in zip(json.loads(raw), translations, strict=True):
            if inp["id"] == out["id"]:
                unique[inp["text"]] = out["translated"]
    for source,target in unique.items():
        add("translate", TRANSLATE, source,target)
    style = {"calm":(0.98,360,"none"),"angry":(1.12,200,"pant"),"sad":(0.9,520,"sigh"),
             "tense":(1.09,210,"inhale"),"whisper":(0.88,480,"none"),"excited":(1.1,180,"none")}
    seen=set()
    for _,items in read("04_dubbing_director.jsonl"):
        for item in items:
            name,text=item["speaker"],item["text"].strip()
            if not text or text in seen: continue
            seen.add(text)
            emotion={"shout":"angry","question":"calm"}.get(item["emotion"],item["emotion"])
            speed,pause,cue=style[emotion]
            add("voice",VOICE,name+" | "+text,dict(segments=[dict(speaker=name,emotion=emotion,
                speed=speed,pause_ms=pause,breath_cue=cue,text=text)]),len(seen)%10==0)
    for index,(prompt,out) in enumerate(read("01_danbooru_director.jsonl")):
        kind=out["sceneType"]
        if kind not in ("combat","character","object","scenery"): continue
        tags=out["tagsEn"].strip().rstrip(", ")+", masterpiece, best quality, anime coloring, clean lineart, no text, no speech bubbles"
        add("tags",TAGS,prompt,dict(prompt_en=tags,negative_extra="text, watermark, speech bubbles",
                                  scene_category="action" if kind=="combat" else kind),index%16==0)
    # Compose dialogue pairs only from training speakers. Never mix in held-out lines.
    rng=random.Random(104)
    clips=[json.loads(r["messages"][2]["content"])["segments"][0] for r in splits["train"] if r["task"]=="voice"]
    pairs=set()
    while len(pairs)<1500-len(clips):
        a,b=rng.sample(clips,2)
        if a["speaker"]==b["speaker"] or len(a["text"])+len(b["text"])>150: continue
        prompt="\n".join(s["speaker"]+" | "+s["text"] for s in (a,b))
        if prompt in pairs: continue
        pairs.add(prompt)
        add("voice",VOICE,prompt,dict(segments=[a,b]))
    locations=[
        ("trên bờ biển","on the seashore"),("trong rừng trúc","bamboo forest"),
        ("giữa sa mạc","desert dunes"),("tại sân ga","railway platform"),
        ("ở thung lũng","mountain valley"),("trên cầu gỗ","wooden bridge"),
        ("trong vườn đào","peach blossom garden"),("giữa đồng cỏ","grassland"),
        ("ở phố cổ","old town street"),("tại bến cảng","harbor pier"),
        ("trên đỉnh núi","mountain peak"),("bên thác nước","waterfall")]
    subjects=[
        ("Khung cảnh vắng người","no humans, landscape","scenery"),
        ("Cô gái tóc đen đứng nhìn về xa","1girl, solo, black hair, standing, looking afar","character"),
        ("Chàng trai tóc bạc đang chạy","1boy, solo, silver hair, running","action"),
        ("Hai kiếm sĩ nam đấu kiếm","2boys, crossed swords, duel","action"),
        ("Nữ cung thủ áo xanh giương cung","1girl, solo, green outfit, drawing bow","action"),
        ("Một chiếc đồng hồ quả quýt","no humans, pocket watch","object"),
        ("Ông lão râu bạc chống gậy","1boy, solo, elderly man, white beard, walking stick","character"),
        ("Nữ hiệp tóc đỏ quỳ một gối","1girl, solo, red hair, kneeling","character")]
    options=[(a,b,c,d) for a in subjects for b in locations
        for c in [("bình minh","dawn"),("đêm trăng","moonlight"),("hoàng hôn","sunset"),("trời mưa","rain")]
        for d in [("góc rộng","wide shot"),("góc thấp","low angle"),("nhìn từ trên","high angle")]]
    existing=sum(r["task"]=="tags" for r in splits["train"])
    for (who,en,kind),(loc,bg),(light,lit),(shot,angle) in rng.sample(options,1500-existing):
        prompt=f"{who} {loc}, {light}, {shot}."
        tags=f"{en}, {angle}, {lit}, {bg}, masterpiece, best quality, anime coloring, clean lineart, no text, no speech bubbles"
        add("tags",TAGS,prompt,dict(prompt_en=tags,negative_extra="text, watermark, speech bubbles",scene_category=kind))
    keys=lambda rows:{r["messages"][1]["content"] for r in rows}
    assert len(keys(splits["train"]))==len(splits["train"])
    assert not (keys(splits["train"]) & keys(splits["valid"]))
    return splits

if __name__ == "__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    for key,rows in build().items():
        random.Random(39).shuffle(rows)
        (OUT/(key+".jsonl")).write_text("".join(encode(r)+"\n" for r in rows),encoding="utf-8")
        print(key,collections.Counter(r["task"] for r in rows))
