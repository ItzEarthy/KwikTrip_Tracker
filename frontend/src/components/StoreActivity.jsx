import { useEffect, useState } from "react";
import { api, photoUrl } from "../api";
import StoreStats from "./StoreStats";
import { RATING_CATEGORIES } from "./ReviewForm";

export function Stars({ rating }) {
  if (!rating) return <span className="text-zinc-400">—</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="text-yellow-400">{"★".repeat(rating)}</span>
      <span className="text-zinc-300">{"★".repeat(5 - rating)}</span>
    </span>
  );
}

export function ReviewCard({ review, onEdit, showStore }) {
  const rated = RATING_CATEGORIES.filter(([k]) => review.ratings?.[k]);
  return (
    <div className="border border-zinc-200 rounded-xl p-3">
      <div className="flex items-start justify-between mb-2 gap-2">
        <div>
          <span className="font-semibold">{review.nickname}</span>
          {showStore && <span className="text-zinc-500 text-sm"> · Store #{review.storeNumber}</span>}
          <span className="text-xs text-zinc-500 ml-2">{new Date(review.createdAt).toLocaleDateString()}</span>
        </div>
        {review.isMine && onEdit && (
          <button onClick={() => onEdit(review)} className="text-sm text-blue-600 hover:underline">
            Edit
          </button>
        )}
      </div>
      {rated.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs mb-2">
          {rated.map(([k, label]) => (
            <div key={k} className="flex justify-between gap-1">
              <span className="text-zinc-600">{label}</span>
              <Stars rating={review.ratings[k]} />
            </div>
          ))}
        </div>
      )}
      {review.comment && <p className="text-sm text-zinc-700 italic">“{review.comment}”</p>}
      {review.photos?.length > 0 && (
        <div className="flex gap-2 flex-wrap mt-2">
          {review.photos.map((p) => (
            <a key={p.id} href={photoUrl(p.filePath)} target="_blank" rel="noreferrer">
              <img src={photoUrl(p.filePath)} alt="" loading="lazy" className="w-20 h-20 object-cover rounded-lg border border-zinc-200" />
            </a>
          ))}
        </div>
      )}
      {review.isPrivate && <div className="text-xs text-zinc-500 italic mt-1">🔒 Comment and photos are visible to friends only</div>}
    </div>
  );
}

export default function StoreActivity({ storeNumber, onEdit }) {
  const [reviews, setReviews] = useState(null);

  useEffect(() => {
    api(`/locations/${encodeURIComponent(storeNumber)}/activity`)
      .then((d) => setReviews(d.reviews))
      .catch(() => setReviews([]));
  }, [storeNumber]);

  if (!reviews) return <div className="p-4 text-center text-zinc-500">Loading reviews…</div>;

  return (
    <div className="flex flex-col gap-3">
      <StoreStats storeNumber={storeNumber} />
      {reviews.length === 0 ? (
        <p className="text-center text-zinc-500 py-4">No reviews yet for this store.</p>
      ) : (
        reviews.map((r) => <ReviewCard key={r.id} review={r} onEdit={onEdit} />)
      )}
    </div>
  );
}
