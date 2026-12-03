import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';

export default function Loading() {
  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Cover Skeleton */}
          <div className="md:col-span-1">
            <div className="w-full aspect-[3/4] bg-gray-200 rounded-xl animate-pulse"></div>
            <div className="mt-6 space-y-3">
              <div className="h-14 bg-gray-200 rounded-xl animate-pulse"></div>
              <div className="h-14 bg-gray-200 rounded-xl animate-pulse"></div>
              <div className="flex gap-3">
                 <div className="flex-1 h-12 bg-gray-200 rounded-xl animate-pulse"></div>
                 <div className="flex-1 h-12 bg-gray-200 rounded-xl animate-pulse"></div>
              </div>
            </div>
          </div>

          {/* Details Skeleton */}
          <div className="md:col-span-2 space-y-6">
            <div className="h-12 w-3/4 bg-gray-200 rounded-xl animate-pulse"></div>
            <div className="h-6 w-1/4 bg-gray-200 rounded-xl animate-pulse"></div>
            
            <div className="h-24 w-full bg-gray-100 rounded-xl animate-pulse"></div>

            <div className="space-y-3">
               <div className="h-4 w-20 bg-gray-200 rounded animate-pulse"></div>
               <div className="flex gap-2">
                  <div className="h-8 w-24 bg-gray-200 rounded-full animate-pulse"></div>
                  <div className="h-8 w-24 bg-gray-200 rounded-full animate-pulse"></div>
                  <div className="h-8 w-24 bg-gray-200 rounded-full animate-pulse"></div>
               </div>
            </div>

            <div className="h-64 w-full bg-white rounded-[2.5rem] border border-gray-100 animate-pulse"></div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
