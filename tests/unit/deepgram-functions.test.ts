import { describe, expect, it } from 'vitest';
import {
  FUNCTION_MAP,
  getDrugInfo,
  lookupOrder,
  placeOrder,
} from '../../supabase/functions/_shared/deepgram-functions';

describe('reference pharmacy functions (port of pharmacy_functions.py)', () => {
  it('exposes the same function map as the reference', () => {
    expect(Object.keys(FUNCTION_MAP).sort()).toEqual([
      'get_drug_info',
      'lookup_order',
      'place_order',
    ]);
  });

  it('looks up drugs case-insensitively and reports unknown drugs', () => {
    expect(getDrugInfo({ drug_name: 'METFORMIN' })).toMatchObject({ price: 12.5, quantity: 60 });
    expect(getDrugInfo({ drug_name: 'toString' })).toEqual({ error: "Drug 'toString' not found" });
  });

  it('places sequential orders with the predefined quantity and looks them up', () => {
    const first = placeOrder({ customer_name: 'A', drug_name: 'lisinopril' }) as {
      order_id: number;
    };
    const second = placeOrder({ customer_name: 'B', drug_name: 'lisinopril' }) as {
      order_id: number;
    };
    expect(second.order_id).toBe(first.order_id + 1);
    expect(lookupOrder({ order_id: first.order_id })).toMatchObject({
      customer: 'A',
      drug: 'Lisinopril',
      quantity: 30,
      total: 8.75,
      status: 'pending',
    });
    expect(lookupOrder({ order_id: 99999 })).toEqual({ error: 'Order 99999 not found' });
    expect(() => lookupOrder({})).toThrow(TypeError);
  });
});
