import { expect, it } from "vitest";
import { emptyCheckpoint, operationFor, cancelChapter, ownedLease, runChapterPhases } from "@/lib/studio/chapter-execution";

const legacy = { completedPageNumbers:[1,2], pageIds:["first","second"], pendingUpgrades:[2], upgradedHeroPages:[1] };
it("recovers an existing Ultra run without discarding committed pages",()=>{
  expect(operationFor(legacy,2)).toBe("upgrade");
  const cp = {...emptyCheckpoint(), ...legacy, operation:"upgrade" as const, lease:"old", previousChapterStatus:"COMPLETED" as const};
  expect(cancelChapter(cp)).toMatchObject({status:"COMPLETED",chapterStatus:"COMPLETED",
    checkpoint:{lease:"",pendingUpgrades:[],upgradedHeroPages:[1],pageIds:["first","second"]}});
  expect(cp.pendingUpgrades).toEqual([2]);
});
it("retains upgrade identity in the gap after the final page commit",()=>{
  const cp = {...legacy,operation:"upgrade",previousChapterStatus:"COMPLETED",pendingUpgrades:[]};
  expect(operationFor(cp,2)).toBe("upgrade");
  expect(operationFor({...cp,previousChapterStatus:undefined},2)).toBeNull();
});
it("identifies ordinary unfinished production and keeps its saved pages",()=>{
  const partial = {...legacy,pendingUpgrades:[]};
  expect(operationFor(partial,3)).toBe("produce");
  expect(cancelChapter({...emptyCheckpoint(), ...partial})).toMatchObject({
    status:"CANCELLED",chapterStatus:"DRAFT",checkpoint:{pageIds:legacy.pageIds},
  });
});
it.each([{}, {...legacy,upgradedHeroPages:[2]}, {...legacy,upgradedHeroPages:null}, {...legacy,pendingUpgrades:[]}, {...legacy,pendingUpgrades:[4]},
  {...legacy,pageIds:["first"]}, {...legacy,completedPageNumbers:[1,1]},
  {...legacy,operation:"upgrade"}, {...legacy,operation:"produce"}])("pauses ambiguous legacy data %j", raw=>{
  expect(operationFor(raw,2)).toBeNull();
});
it("requires the current active lease to save a late render",()=>{
  const old = ownedLease("job","old");
  expect(old.status.in).not.toContain("COMPLETED");
  expect(old.status.in).not.toContain("CANCELLED");
  expect(JSON.stringify({lease:"new"}).startsWith(old.resultJson.startsWith)).toBe(false);
  expect(JSON.stringify({lease:"old",other:1}).startsWith(old.resultJson.startsWith)).toBe(true);
});
it("never commits a previous render for an already upgraded page",async()=>{
  const cp={...emptyCheckpoint(),...structuredClone(legacy),pendingUpgrades:[1,2]};
  const committed:number[]=[];
  await runChapterPhases(cp,2,{
    script:async()=>{throw Error("unexpected script");},release:async()=>{},saveScript:async()=>{},
    render:async n=>String(n),commit:async n=>{committed.push(n);},
  });
  expect(committed).toEqual([2]);
});
it("keeps the pending page available after a render failure",async()=>{
  const cp={...emptyCheckpoint(),...legacy};
  await expect(runChapterPhases(cp,2,{
    script:async()=>{throw Error("unexpected script");}, release:async()=>{}, saveScript:async()=>{},
    render:async()=>{throw Error("renderer unavailable");},
  })).rejects.toThrow("renderer unavailable");
  expect(cp.pendingUpgrades).toEqual([2]);
  expect(cp.upgradedHeroPages).toEqual([1]);
});
