import Image from 'next/image';
import type { Item } from '../lib/api';

export function ItemIcon({ item }: { item: Pick<Item, 'iconPath'> }) {
  return <Image alt="" aria-hidden="true" src={item.iconPath} width={64} height={64} unoptimized draggable={false} />;
}
