/** Football only: the Edge Function reads API-Football. */
export const isFootballSport = (name?: string | null) =>
  ['bong da', 'football', 'soccer'].includes(
    (name ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .trim(),
  );
