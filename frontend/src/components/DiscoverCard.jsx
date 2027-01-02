import { useContext, useState, useRef, useEffect } from "react";
import { UserContext } from "../context/UserContext";
import { getRank } from "../utils/rankSystem";
import {
    resolveMediaUrl,
    isMediaFailed,
    markMediaFailed,
    clearMediaFailed,
    isSignedMediaUrlExpired,
    refreshPostMediaUrl,
} from "../utils/mediaUrl";

const DiscoverCard = ({ post }) => {
    const { posts } = useContext(UserContext);
    const [refreshedVideoUrl, setRefreshedVideoUrl] = useState(null);
    const retriedRefreshRef = useRef(false);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        retriedRefreshRef.current = false;
        setRefreshedVideoUrl(null);
    }, [post?.id, post?.videoUrl]);

    //creator total respects
    const creatorPosts = posts.filter(
        (p) => p.creatorId === post.creatorId
    );

    const totalRespects = creatorPosts.reduce(
        (sum, p) => sum + p.totalRespects,
        0
    );

    const rank = getRank(totalRespects);
    const rawVideoInput = refreshedVideoUrl || post?.videoUrl;
    const resolvedVideoUrl = resolveMediaUrl(rawVideoInput, { allowExpired: false });
    const [videoFailed, setVideoFailed] = useState(() => !resolvedVideoUrl || isMediaFailed(resolvedVideoUrl));

    useEffect(() => {
        const unchecked = resolveMediaUrl(rawVideoInput);
        if (unchecked && isSignedMediaUrlExpired(unchecked) && post?.id && !retriedRefreshRef.current) {
            retriedRefreshRef.current = true;
            refreshPostMediaUrl(post.id).then((fresh) => {
                if (!isMountedRef.current || !fresh?.videoUrl || fresh.videoUrl === unchecked) return;
                clearMediaFailed(fresh.videoUrl);
                setRefreshedVideoUrl(fresh.videoUrl);
                setVideoFailed(false);
            });
        }
        setVideoFailed(!resolvedVideoUrl || isMediaFailed(resolvedVideoUrl));
    }, [post?.id, resolvedVideoUrl, rawVideoInput]);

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
                        if (post?.id && !retriedRefreshRef.current) {
                            retriedRefreshRef.current = true;
                            refreshPostMediaUrl(post.id).then((fresh) => {
                                if (!isMountedRef.current || !fresh?.videoUrl || fresh.videoUrl === resolvedVideoUrl) return;
                                clearMediaFailed(fresh.videoUrl);
                                setRefreshedVideoUrl(fresh.videoUrl);
                                setVideoFailed(false);
                            });
                        }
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