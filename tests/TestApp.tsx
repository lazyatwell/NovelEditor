// Dedicated UI test entry: the production entry always uses durable platform storage.
import './ui-storage-fixture.ts';
import { configureAccountOrigin } from '../lib/account-origin.ts';
import '../App.tsx';
configureAccountOrigin('https://sync.example.com:8443');
