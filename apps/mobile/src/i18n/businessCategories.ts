import { businessCategoriesEs } from './es/businessCategories';
import { localize } from './localize';

/**
 * Names for the kinds of business that business search results carry: Overture Maps Places
 * category ids (`coffee_shop`; the index stores `taxonomy.primary`, and older releases' legacy ids
 * such as `church_cathedral` are kept too), and TomTom's category words (`petrol station`), keyed by
 * {@link businessCategoryKey}. Covers the common kinds; any other is shown as its id in plain
 * English ({@link businessCategoryName}).
 */
export const businessCategoriesEn = {
  restaurant: 'Restaurant',
  fast_food_restaurant: 'Fast food',
  pizza_restaurant: 'Pizza',
  mexican_restaurant: 'Mexican restaurant',
  chinese_restaurant: 'Chinese restaurant',
  italian_restaurant: 'Italian restaurant',
  japanese_restaurant: 'Japanese restaurant',
  sushi_restaurant: 'Sushi',
  thai_restaurant: 'Thai restaurant',
  indian_restaurant: 'Indian restaurant',
  american_restaurant: 'American restaurant',
  burger_restaurant: 'Burgers',
  chicken_restaurant: 'Chicken',
  sandwich_shop: 'Sandwiches',
  seafood_restaurant: 'Seafood restaurant',
  steakhouse: 'Steakhouse',
  barbecue_restaurant: 'Barbecue',
  breakfast_and_brunch_restaurant: 'Breakfast and brunch',
  diner: 'Diner',
  cafe: 'Café',
  cafe_pub: 'Café',
  coffee_shop: 'Coffee shop',
  bakery: 'Bakery',
  ice_cream_shop: 'Ice cream',
  bar: 'Bar',
  pub: 'Pub',
  gas_station: 'Gas station',
  petrol_station: 'Gas station',
  ev_charging_station: 'EV charging',
  electric_vehicle_station: 'EV charging',
  car_wash: 'Car wash',
  automotive_repair: 'Auto repair',
  car_dealer: 'Car dealer',
  parking: 'Parking',
  parking_garage: 'Parking garage',
  open_parking_area: 'Parking lot',
  grocery_store: 'Grocery store',
  supermarket: 'Supermarket',
  convenience_store: 'Convenience store',
  pharmacy: 'Pharmacy',
  drugstore: 'Drugstore',
  hospital: 'Hospital',
  hospital_polyclinic: 'Hospital',
  urgent_care_clinic: 'Urgent care',
  doctor: 'Doctor',
  dentist: 'Dentist',
  veterinarian: 'Veterinarian',
  bank: 'Bank',
  atms: 'ATM',
  atm: 'ATM',
  cash_dispenser: 'ATM',
  credit_union: 'Credit union',
  hotel: 'Hotel',
  motel: 'Motel',
  hotel_motel: 'Hotel',
  school: 'School',
  elementary_school: 'Elementary school',
  middle_school: 'Middle school',
  high_school: 'High school',
  college_university: 'College',
  church_cathedral: 'Church',
  church: 'Church',
  place_of_worship: 'Place of worship',
  post_office: 'Post office',
  library: 'Library',
  park: 'Park',
  gym: 'Gym',
  shop: 'Shop',
  shopping_center: 'Shopping center',
  department_store: 'Department store',
  discount_store: 'Discount store',
  clothing_store: 'Clothing store',
  hardware_store: 'Hardware store',
  home_improvement_store: 'Home improvement store',
  electronics_store: 'Electronics store',
  liquor_store: 'Liquor store',
  pet_store: 'Pet store',
  beauty_salon: 'Beauty salon',
  hair_salon: 'Hair salon',
  laundromat: 'Laundromat',
  police_department: 'Police',
  fire_department: 'Fire station',
  airport: 'Airport',
  train_station: 'Train station',
  railway_station: 'Train station',
  bus_station: 'Bus station',
  movie_theater: 'Movie theater',
  cinema: 'Movie theater',
  museum: 'Museum',
  casual_eatery: 'Restaurant',
  christian_place_of_worship: 'Church',
  buddhist_place_of_worship: 'Buddhist temple',
  hindu_place_of_worship: 'Hindu temple',
  jewish_place_of_worship: 'Synagogue',
  muslim_place_of_worship: 'Mosque',
  bank_or_credit_union: 'Bank',
  pharmacy_and_drug_store: 'Pharmacy',
  fueling_station: 'Gas station',
  truck_gas_station: 'Truck stop',
  parking_lot: 'Parking lot',
  general_hospital: 'Hospital',
  emergency_department: 'Emergency room',
  walk_in_clinic: 'Walk-in clinic',
  primary_care_or_general_clinic: 'Clinic',
  dental_clinic: 'Dentist',
  general_dentistry: 'Dentist',
  doctors_office: 'Doctor',
  auto_dealer: 'Car dealer',
  vehicle_dealer: 'Car dealer',
  automotive_service: 'Auto service',
  police_station: 'Police',
  fire_station: 'Fire station',
  shopping_mall: 'Shopping mall',
  superstore: 'Superstore',
  warehouse_club_store: 'Warehouse club',
  hardware_home_and_garden_store: 'Hardware store',
  fashion_and_apparel_store: 'Clothing store',
  food_and_beverage_store: 'Food store',
  animal_and_pet_store: 'Pet store',
  personal_care_and_beauty_store: 'Beauty store',
  laundry_service: 'Laundry',
  inn: 'Inn',
  lodging: 'Lodging',
} as const;

const names = localize(businessCategoriesEn, businessCategoriesEs) as Record<
  string,
  string | undefined
>;

/** The form a category is looked up in: "Café/Pub" → "cafe_pub". */
export function businessCategoryKey(category: string): string {
  return category
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * What a business result's category is called in the app's language, or, for a kind without a
 * name here, its id in plain English: "mongolian_barbecue_restaurant" → "Mongolian barbecue
 * restaurant".
 */
export function businessCategoryName(category: string | undefined): string | undefined {
  if (!category) return undefined;
  const key = businessCategoryKey(category);
  if (!key) return undefined;
  const named = Object.prototype.hasOwnProperty.call(businessCategoriesEn, key)
    ? names[key]
    : undefined;
  if (named) return named;
  const words = category.replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : undefined;
}
