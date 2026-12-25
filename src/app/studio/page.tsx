import React, { Suspense } from "react";
import { CreativeStudioHub } from "@/views/CreativeStudioHub";

export default function StudioStandalonePage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center text-sm font-semibold">
          Đang khởi động Lumina Creative Studio...
        </div>
      }
    >
      <CreativeStudioHub />
    </Suspense>
  );
}
