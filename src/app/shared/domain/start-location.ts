export interface WorldLocation {
  label: string;
  lat: number;
  lng: number;
}

export interface CountryStartLocations {
  code: string;
  name: string;
  cities: readonly CountryCityLocation[];
}

export interface CountryCityLocation {
  city: string;
  lat: number;
  lng: number;
}

export const START_LOCATION_COUNTRIES: readonly CountryStartLocations[] = [
  {
    code: 'CO',
    name: 'Colombia',
    cities: [
      { city: 'Bogotá', lat: 4.711, lng: -74.0721 },
      { city: 'Medellín', lat: 6.2442, lng: -75.5812 },
      { city: 'Cartagena', lat: 10.391, lng: -75.4794 }
    ]
  },
  {
    code: 'AR',
    name: 'Argentina',
    cities: [
      { city: 'Buenos Aires', lat: -34.6037, lng: -58.3816 },
      { city: 'Mendoza', lat: -32.8895, lng: -68.8458 },
      { city: 'Córdoba', lat: -31.4201, lng: -64.1888 }
    ]
  },
  {
    code: 'MX',
    name: 'México',
    cities: [
      { city: 'Ciudad de México', lat: 19.4326, lng: -99.1332 },
      { city: 'Guadalajara', lat: 20.6597, lng: -103.3496 },
      { city: 'Monterrey', lat: 25.6866, lng: -100.3161 }
    ]
  },
  {
    code: 'ES',
    name: 'España',
    cities: [
      { city: 'Madrid', lat: 40.4168, lng: -3.7038 },
      { city: 'Barcelona', lat: 41.3874, lng: 2.1686 },
      { city: 'Valencia', lat: 39.4699, lng: -0.3763 }
    ]
  },
  {
    code: 'US',
    name: 'Estados Unidos',
    cities: [
      { city: 'Nueva York', lat: 40.7128, lng: -74.006 },
      { city: 'Los Ángeles', lat: 34.0522, lng: -118.2437 },
      { city: 'San Francisco', lat: 37.7749, lng: -122.4194 }
    ]
  },
  {
    code: 'BR',
    name: 'Brasil',
    cities: [
      { city: 'São Paulo', lat: -23.5505, lng: -46.6333 },
      { city: 'Río de Janeiro', lat: -22.9068, lng: -43.1729 },
      { city: 'Salvador', lat: -12.9777, lng: -38.5016 }
    ]
  },
  {
    code: 'CL',
    name: 'Chile',
    cities: [
      { city: 'Santiago', lat: -33.4489, lng: -70.6693 },
      { city: 'Valparaíso', lat: -33.0472, lng: -71.6127 },
      { city: 'Concepción', lat: -36.8201, lng: -73.0444 }
    ]
  },
  {
    code: 'PE',
    name: 'Perú',
    cities: [
      { city: 'Lima', lat: -12.0464, lng: -77.0428 },
      { city: 'Cusco', lat: -13.532, lng: -71.9675 },
      { city: 'Arequipa', lat: -16.409, lng: -71.5375 }
    ]
  },
  {
    code: 'FR',
    name: 'Francia',
    cities: [
      { city: 'París', lat: 48.8566, lng: 2.3522 },
      { city: 'Lyon', lat: 45.764, lng: 4.8357 },
      { city: 'Marsella', lat: 43.2965, lng: 5.3698 }
    ]
  },
  {
    code: 'IT',
    name: 'Italia',
    cities: [
      { city: 'Roma', lat: 41.9028, lng: 12.4964 },
      { city: 'Milán', lat: 45.4642, lng: 9.19 },
      { city: 'Florencia', lat: 43.7696, lng: 11.2558 }
    ]
  },
  {
    code: 'GB',
    name: 'Reino Unido',
    cities: [
      { city: 'Londres', lat: 51.5072, lng: -0.1276 },
      { city: 'Edimburgo', lat: 55.9533, lng: -3.1883 },
      { city: 'Manchester', lat: 53.4808, lng: -2.2426 }
    ]
  },
  {
    code: 'DE',
    name: 'Alemania',
    cities: [
      { city: 'Berlín', lat: 52.52, lng: 13.405 },
      { city: 'Múnich', lat: 48.1351, lng: 11.582 },
      { city: 'Hamburgo', lat: 53.5511, lng: 9.9937 }
    ]
  },
  {
    code: 'JP',
    name: 'Japón',
    cities: [
      { city: 'Tokio', lat: 35.6762, lng: 139.6503 },
      { city: 'Osaka', lat: 34.6937, lng: 135.5023 },
      { city: 'Kioto', lat: 35.0116, lng: 135.7681 }
    ]
  },
  {
    code: 'KR',
    name: 'Corea del Sur',
    cities: [
      { city: 'Seúl', lat: 37.5665, lng: 126.978 },
      { city: 'Busan', lat: 35.1796, lng: 129.0756 },
      { city: 'Incheon', lat: 37.4563, lng: 126.7052 }
    ]
  },
  {
    code: 'CA',
    name: 'Canadá',
    cities: [
      { city: 'Toronto', lat: 43.6532, lng: -79.3832 },
      { city: 'Vancouver', lat: 49.2827, lng: -123.1207 },
      { city: 'Montreal', lat: 45.5019, lng: -73.5674 }
    ]
  },
  {
    code: 'AU',
    name: 'Australia',
    cities: [
      { city: 'Sídney', lat: -33.8688, lng: 151.2093 },
      { city: 'Melbourne', lat: -37.8136, lng: 144.9631 },
      { city: 'Brisbane', lat: -27.4698, lng: 153.0251 }
    ]
  },
  {
    code: 'ZA',
    name: 'Sudáfrica',
    cities: [
      { city: 'Ciudad del Cabo', lat: -33.9249, lng: 18.4241 },
      { city: 'Johannesburgo', lat: -26.2041, lng: 28.0473 },
      { city: 'Durban', lat: -29.8587, lng: 31.0218 }
    ]
  },
  {
    code: 'MA',
    name: 'Marruecos',
    cities: [
      { city: 'Marrakech', lat: 31.6295, lng: -7.9811 },
      { city: 'Casablanca', lat: 33.5731, lng: -7.5898 },
      { city: 'Rabat', lat: 34.0209, lng: -6.8416 }
    ]
  },
  {
    code: 'KE',
    name: 'Kenia',
    cities: [
      { city: 'Nairobi', lat: -1.2921, lng: 36.8219 },
      { city: 'Mombasa', lat: -4.0435, lng: 39.6682 },
      { city: 'Kisumu', lat: -0.0917, lng: 34.768 }
    ]
  },
  {
    code: 'EG',
    name: 'Egipto',
    cities: [
      { city: 'El Cairo', lat: 30.0444, lng: 31.2357 },
      { city: 'Alejandría', lat: 31.2001, lng: 29.9187 },
      { city: 'Luxor', lat: 25.6872, lng: 32.6396 }
    ]
  },
  {
    code: 'IN',
    name: 'India',
    cities: [
      { city: 'Mumbai', lat: 19.076, lng: 72.8777 },
      { city: 'Nueva Delhi', lat: 28.6139, lng: 77.209 },
      { city: 'Bengaluru', lat: 12.9716, lng: 77.5946 }
    ]
  },
  {
    code: 'TH',
    name: 'Tailandia',
    cities: [
      { city: 'Bangkok', lat: 13.7563, lng: 100.5018 },
      { city: 'Chiang Mai', lat: 18.7883, lng: 98.9853 },
      { city: 'Phuket', lat: 7.8804, lng: 98.3923 }
    ]
  },
  {
    code: 'AE',
    name: 'Emiratos Árabes Unidos',
    cities: [
      { city: 'Dubái', lat: 25.2048, lng: 55.2708 },
      { city: 'Abu Dabi', lat: 24.4539, lng: 54.3773 }
    ]
  },
  {
    code: 'NZ',
    name: 'Nueva Zelanda',
    cities: [
      { city: 'Auckland', lat: -36.8509, lng: 174.7645 },
      { city: 'Wellington', lat: -41.2866, lng: 174.7756 },
      { city: 'Christchurch', lat: -43.5321, lng: 172.6362 }
    ]
  },
  {
    code: 'PT',
    name: 'Portugal',
    cities: [
      { city: 'Lisboa', lat: 38.7223, lng: -9.1393 },
      { city: 'Oporto', lat: 41.1579, lng: -8.6291 }
    ]
  },
  {
    code: 'NL',
    name: 'Países Bajos',
    cities: [
      { city: 'Ámsterdam', lat: 52.3676, lng: 4.9041 },
      { city: 'Róterdam', lat: 51.9244, lng: 4.4777 }
    ]
  }
] as const;

export type StartLocationMode =
  | 'RANDOM_WORLD'
  | 'CURRENT_LOCATION'
  | 'COUNTRY'
  | 'CUSTOM_SEARCH';

export interface StartLocationSelection {
  mode: StartLocationMode;
  countryCode: string | null;
  searchLocation: WorldLocation | null;
  hostLocation: { lat: number; lng: number } | null;
}

export const RANDOM_WORLD_LOCATIONS: readonly WorldLocation[] =
  START_LOCATION_COUNTRIES.flatMap((country) =>
    country.cities.map((city) => ({
      label: city.city,
      lat: city.lat,
      lng: city.lng
    }))
  );

export const DEFAULT_START_LOCATION_SELECTION: StartLocationSelection = {
  mode: 'RANDOM_WORLD',
  countryCode: null,
  searchLocation: null,
  hostLocation: null
};
