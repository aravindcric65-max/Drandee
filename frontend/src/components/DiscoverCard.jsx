import { useContext, useState } from "react";
import { UserContext } from "../context/UserContext";
import { getRank } from "../utils/rankSystem";
import { resolveMediaUrl, isMediaFailed, markMediaFailed } from "../utils/mediaUrl";

const DiscoverCard = ({ post }) => {
    const { posts } = useContext(UserContext);

    //creator total respects
    const creatorPosts = posts.filter(
        (p) => p.creatorId === post.creatorId
    );

    const totalRespects = creatorPosts.reduce(
        (sum, p) => sum + p.totalRespects,
        0
    );

    const rank = getRank(totalRespects);
    const resolvedVideoUrl = resolveMediaUrl(post.videoUrl);
    const [videoFailed, setVideoFailed] = useState(() => !resolvedVideoUrl || isMediaFailed(resolvedVideoUrl));

    return (
        <div className="discover-card">
            {resolvedVideoUrl && !videoFailed ? (
                <video
                    src={resolvedVideoUrl}
                    muted
                    playsInline
                    preload="metadata"
                    onError={() => {
                        if (resolvedVideoUrl) markMediaFailed(resolvedVideoUrl);
                        setVideoFailed(true);
                    }}
                />
            ) : (
                <div className="w-full aspect-[4/5] bg-[var(--bg-secondary)] text-[var(--text-muted)] flex items-center justify-center text-xs">
                    Media not available
                </div>
            )}

            <div className="discover-info">
                <span>{post.creatorName}</span>
                <span>{rank}</span>
            </div>

            <div className="discover-respects">
                {post.totalRespects} Respects
            </div>
        </div>
    );
};

export default DiscoverCard;