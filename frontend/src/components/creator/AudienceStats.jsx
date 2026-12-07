import React from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Users, MapPin, Clock, User2 } from 'lucide-react';

export const AudienceStats = ({ audience, isLoading }) => {
  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-6">
          <div className="h-6 w-40 bg-[var(--bg-primary)] rounded mb-4 animate-pulse" />
          <div className="h-[200px] bg-[var(--bg-primary)] rounded animate-pulse" />
        </div>
        <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-6">
          <div className="h-6 w-40 bg-[var(--bg-primary)] rounded mb-4 animate-pulse" />
          <div className="h-[200px] bg-[var(--bg-primary)] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (!audience || Object.keys(audience).length === 0) {
    return (
      <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-6 flex flex-col items-center justify-center h-[300px]">
        <Users className="w-12 h-12 text-[var(--text-muted)] mb-4" />
        <p className="text-[var(--text-muted)] text-lg">No audience data yet</p>
        <p className="text-[var(--text-muted)] text-sm mt-2">Grow your following to see audience insights</p>
      </div>
    );
  }

  const { topLocations = [], activeTimes = [], genderSplit = [], ageSplit = [] } = audience;

  // Chart colors
  const COLORS = ['var(--primary)', 'var(--accent-gold, #F59E0B)', 'var(--text-link, #FF6B8B)', '#10B981', '#3B82F6'];

  return (
    <div className="space-y-6">
      {/* Top Locations */}
      {topLocations.length > 0 && (
        <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-4 sm:p-6">
          <div className="flex items-center gap-2 mb-4">
            <MapPin className="w-5 h-5 text-[var(--primary)]" />
            <h3 className="text-[var(--text-primary)] text-lg font-bold">Top Locations</h3>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={topLocations} layout="vertical" margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis type="number" stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
              <YAxis 
                type="category" 
                dataKey="location" 
                stroke="var(--text-muted)" 
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                width={100}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'var(--bg-elevated)', 
                  border: '1px solid var(--border)', 
                  borderRadius: '12px',
                  color: 'var(--text-primary)'
                }}
              />
              <Bar dataKey="count" name="Followers">
                {topLocations.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Active Times */}
      {activeTimes.length > 0 && (
        <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-4 sm:p-6">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-5 h-5 text-[var(--primary)]" />
            <h3 className="text-[var(--text-primary)] text-lg font-bold">Peak Activity Hours</h3>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={activeTimes} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis 
                dataKey="hour" 
                stroke="var(--text-muted)" 
                tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                tickFormatter={(hour) => `${hour}:00`}
              />
              <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'var(--bg-elevated)', 
                  border: '1px solid var(--border)', 
                  borderRadius: '12px',
                  color: 'var(--text-primary)'
                }}
                labelFormatter={(hour) => `${hour}:00`}
              />
              <Bar dataKey="count" fill="var(--primary)" name="Interactions" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Gender & Age Split - Side by Side on Desktop */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Gender Split */}
        {genderSplit.length > 0 && (
          <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-4 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <User2 className="w-5 h-5 text-[var(--primary)]" />
              <h3 className="text-[var(--text-primary)] text-lg font-bold">Gender Split</h3>
            </div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={genderSplit} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis 
                  dataKey="gender" 
                  stroke="var(--text-muted)" 
                  tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                  tickFormatter={(gender) => gender.charAt(0).toUpperCase() + gender.slice(1)}
                />
                <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'var(--bg-elevated)', 
                    border: '1px solid var(--border)', 
                    borderRadius: '12px',
                    color: 'var(--text-primary)'
                  }}
                />
                <Bar dataKey="count" name="Followers">
                  {genderSplit.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Age Split */}
        {ageSplit.length > 0 && (
          <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-xl p-4 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <Users className="w-5 h-5 text-[var(--primary)]" />
              <h3 className="text-[var(--text-primary)] text-lg font-bold">Age Groups</h3>
            </div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={ageSplit} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis 
                  dataKey="ageGroup" 
                  stroke="var(--text-muted)" 
                  tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                />
                <YAxis stroke="var(--text-muted)" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'var(--bg-elevated)', 
                    border: '1px solid var(--border)', 
                    borderRadius: '12px',
                    color: 'var(--text-primary)'
                  }}
                />
                <Bar dataKey="count" name="Followers">
                  {ageSplit.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
