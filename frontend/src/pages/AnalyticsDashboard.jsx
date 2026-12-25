import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { BarChart3 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BrandLoader from '../components/BrandLoader';
import RankProgressCard from '../components/studio/RankProgressCard';
import KpiGrid from '../components/studio/KpiGrid';
import TopPosts from '../components/studio/TopPosts';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const GrowthChart = lazyWithRetry(() => import('../components/studio/GrowthChart'));

const AnalyticsDashboard = () => {
  const { user } = useAuth() || {};
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [summary, setSummary] = useState(null);
  const [growth, setGrowth] = useState([]);
  const [topPosts, setTopPosts] = useState([]);

  const isMountedRef = useRef(true);

  useEffect(() => {
    document.title = 'Analytics Dashboard — Drandee';
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchAnalyticsData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [summaryRes, growthRes, topPostsRes] = await Promise.all([
        fetch('/api/studio/summary'),
        fetch('/api/studio/growth'),
        fetch('/api/studio/top-posts'),
      ]);

      if (!isMountedRef.current) return;

      if (!summaryRes.ok || !growthRes.ok || !topPostsRes.ok) {
        throw new Error('Failed to fetch analytics data');
      }

      const [summaryData, growthData, topPostsData] = await Promise.all([
        summaryRes.json(),
        growthRes.json(),
        topPostsRes.json(),
      ]);

      if (!isMountedRef.current) return;

      setSummary(summaryData || null);
      setGrowth(Array.isArray(growthData?.growth) ? growthData.growth : []);
      setTopPosts(Array.isArray(topPostsData?.posts) ? topPostsData.posts : []);
    } catch (err) {
      if (!isMountedRef.current) return;
      console.error('Failed to fetch analytics data:', err);
      setError(err.message || 'Failed to load analytics data');
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchAnalyticsData();
  }, [fetchAnalyticsData]);

  if (loading) {
    return (
      <div className="min-h-[100dvh] lg:pl-[240px] lg:pt-16 bg-[var(--bg,var(--bg-primary))] flex justify-center items-center">
        <BrandLoader size={48} label="Loading Analytics" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[100dvh] lg:pl-[240px] lg:pt-16 pb-[calc(88px+env(safe-area-inset-bottom))] bg-[var(--bg,var(--bg-primary))] text-[var(--text,var(--text-primary))]">
        <div className="max-w-5xl mx-auto px-4 py-8">
          <div
            role="alert"
            className="rounded-2xl border border-[var(--error,#FF3B30)]/40 bg-[var(--card,var(--bg-elevated))] px-5 py-4 flex items-center justify-between gap-4 flex-wrap text-[var(--text,var(--text-primary))]"
          >
            <span className="text-sm font-medium">{error}</span>
            <button
              type="button"
              onClick={fetchAnalyticsData}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--primary-btn,var(--primary))] text-white text-sm font-semibold hover:opacity-90 transition-opacity"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasData = summary?.hasData !== false;

  return (
    <div className="min-h-[100dvh] overflow-y-auto lg:pl-[240px] lg:pt-16 pb-[calc(92px+env(safe-area-inset-bottom))] bg-[var(--bg,var(--bg-primary))] text-[var(--text,var(--text-primary))]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text,var(--text-primary))] flex items-center gap-3">
              <BarChart3 className="w-7 h-7 text-[var(--primary,#FF073A)]" />
              Analytics Dashboard
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Last 30 days · Creator performance and tier progress
            </p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-medium border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            Last 30 days
          </span>
        </div>

        {!hasData ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card,var(--bg-elevated))] p-8 text-center">
            <BarChart3 className="w-16 h-16 mx-auto mb-4 text-[var(--muted,var(--text-muted))]" />
            <h2 className="text-xl font-bold text-[var(--text,var(--text-primary))] mb-2">
              No Analytics Data Yet
            </h2>
            <p className="text-sm text-[var(--muted,var(--text-muted))] max-w-md mx-auto">
              Start creating and sharing content to see your analytics dashboard populate with insights.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Rank Progress Card */}
            <div className="w-full">
              <RankProgressCard rank={summary?.rank} tier={summary?.tier} points={summary?.points} />
            </div>

            {/* KPI Grid */}
            <section className="w-full" aria-labelledby="analytics-overview-heading">
              <h2
                id="analytics-overview-heading"
                className="text-base sm:text-lg font-bold text-[var(--text,var(--text-primary))] mb-3"
              >
                Overview
              </h2>
              <KpiGrid summary={summary} />
            </section>

            {/* Growth Chart */}
            <div className="w-full">
              <Suspense fallback={null}>
                <GrowthChart growth={growth} />
              </Suspense>
            </div>

            {/* Top Posts */}
            <div className="w-full">
              <TopPosts posts={topPosts} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AnalyticsDashboard;
