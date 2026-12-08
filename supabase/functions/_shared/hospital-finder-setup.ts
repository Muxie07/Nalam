/**
 * Builds the facility finder from environment settings, for both hosts.
 * GOOGLE_MAPS_API_KEY (server-side only) enables Google Geocoding and Routes; without it the
 * free OpenStreetMap geocoder is used, then the directory's own locality names.
 */
import {
  DirectoryLocalityGeocoder,
  type FacilityDirectory,
  type FinderDependencies,
  type Geocoder,
  GeocoderChain,
  GoogleGeocoder,
  GoogleRoutes,
  NominatimGeocoder,
  UsageMeter,
} from './hospital-finder.ts';

export interface FinderSettings {
  directory: FacilityDirectory;
  googleMapsKey?: string;
  /** Set to "off" to stop using OpenStreetMap (e.g. in production with a Google key). */
  openStreetMap?: string;
  fetcher?: typeof fetch;
}

export function createHospitalFinder(settings: FinderSettings): FinderDependencies & {
  usage: UsageMeter;
  geocoders: string[];
} {
  const usage = new UsageMeter();
  const fetcher = settings.fetcher ?? fetch;
  const geocoders: Geocoder[] = [];
  const key = settings.googleMapsKey?.trim();
  if (key) geocoders.push(new GoogleGeocoder(key, usage, fetcher));
  if (settings.openStreetMap !== 'off') geocoders.push(new NominatimGeocoder(usage, fetcher));
  geocoders.push(new DirectoryLocalityGeocoder(settings.directory));
  return {
    directory: settings.directory,
    geocoder: new GeocoderChain(geocoders),
    routes: key ? new GoogleRoutes(key, usage, fetcher) : undefined,
    usage,
    geocoders: geocoders.map((g) => g.name),
  };
}
