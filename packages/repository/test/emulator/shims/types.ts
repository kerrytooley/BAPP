// Type-only namespace matching how the repositories use FirebaseFirestoreTypes.
import type * as fs from 'firebase/firestore';
// eslint-disable-next-line @typescript-eslint/no-namespace
export declare namespace FirebaseFirestoreTypes {
  type Module = fs.Firestore;
  type DocumentData = fs.DocumentData;
  type DocumentReference = fs.DocumentReference;
  type DocumentSnapshot = fs.DocumentSnapshot;
  type Query = fs.Query;
  type QuerySnapshot = fs.QuerySnapshot;
}
