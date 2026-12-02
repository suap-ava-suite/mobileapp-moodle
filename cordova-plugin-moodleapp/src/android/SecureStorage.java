// (C) Copyright 2015 Moodle Pty Ltd.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package com.moodle.moodlemobile;

import android.os.Build;
import android.util.Log;
import android.content.Context;
import android.content.SharedPreferences;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.io.IOException;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;
import org.apache.cordova.CordovaPlugin;
import org.apache.cordova.CallbackContext;

import com.adobe.phonegap.push.EncryptionHandler;
import com.adobe.phonegap.push.PushConstants;
import java.util.UUID;

public class SecureStorage extends CordovaPlugin {

    private static final String TAG = "SecureStorage";
    private static final String SHARED_PREFS_NAME = "moodlemobile_shared_prefs";
    private static final String PUSH_PUBLIC_KEY_PREF = "SODIUM_KEY_PUBLIC";
    private static final String PUSH_PRIVATE_KEY_PREF = "SODIUM_KEY_PRIVATE";
    private static final String IFRN_RETIRED = "IFRN_P04_RETIRED";
    private static final Object IFRN_STORAGE_LOCK = new Object();
    private static final String IFRN_DURABILITY_MARKER = "IFRN_P04_KEY_WRITE";

    @Override
    public boolean execute(String action, JSONArray args, CallbackContext callbackContext) {
        try {
            switch (action) {
                case "ifrnSessionProtocol": {
                    if (!preferences.getBoolean("IFRNSessionProtocol", false)
                            || !EncryptionHandler.Companion.encryptionSupported()) {
                        callbackContext.success("disabled");
                        return true;
                    }
                    this.cordova.getThreadPool().execute(() -> {
                        try {
                            KeyStore.getInstance("AndroidKeyStore").load(null);
                            // This bridge implements both durable write and versioned retirement.
                            callbackContext.success("ifrn-session-protocol-v1");
                        } catch (Exception ignored) {
                            callbackContext.error("IFRN session storage unavailable.");
                        }
                    });
                    return true;
                }
                case "get":
                    callbackContext.success(this.get(args.getJSONArray(0), args.getString(1)));

                    return true;
                case "store":
                    this.store(args.getJSONObject(0), args.getString(1), false);
                    callbackContext.success();

                    return true;
                case "storeDurable": {
                    final JSONObject data = args.getJSONObject(0);
                    final String collection = args.getString(1);
                    this.cordova.getThreadPool().execute(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                synchronized (IFRN_STORAGE_LOCK) {
                                    if (isIfrnVersion(collection) && getSharedPreferences(collection).contains(IFRN_RETIRED)) {
                                        throw new IOException("Credential version is retired.");
                                    }
                                    SecureStorage.this.store(data, collection, true);
                                }
                                callbackContext.success("ifrn-secure-commit-v1");
                            } catch (Throwable e) {
                                Log.e(TAG, "Failed executing durable secure storage write");
                                callbackContext.error("Durable secure storage write failed.");
                            }
                        }
                    });

                    return true;
                }
                case "delete":
                    this.delete(args.getJSONArray(0), args.getString(1));
                    callbackContext.success();

                    return true;
                case "retireIfrnCollection": {
                    final String collection = args.getString(0);
                    if (!isIfrnVersion(collection)) {
                        callbackContext.error("Invalid IFRN credential version.");
                        return true;
                    }
                    this.cordova.getThreadPool().execute(() -> {
                        try {
                            synchronized (IFRN_STORAGE_LOCK) {
                                if (!getSharedPreferences(collection).edit().clear().putBoolean(IFRN_RETIRED, true).commit()) {
                                    throw new IOException("Credential retirement was not confirmed.");
                                }
                            }
                            callbackContext.success("ifrn-secure-retired-v1");
                        } catch (Throwable ignored) {
                            callbackContext.error("Could not retire IFRN credential version.");
                        }
                    });
                    return true;
                }
                case "deleteCollection":
                    final String collection = args.getString(0);
                    if (isIfrnVersion(collection)) {
                        callbackContext.error("Use durable IFRN credential retirement.");
                        return true;
                    }
                    this.deleteCollection(collection);
                    callbackContext.success();

                    return true;
            }
        } catch (Throwable e) {
            Log.e(TAG, "Failed executing action: " + action, e);
            callbackContext.error(e.getMessage());
        }

        return false;
    }

    /**
     * Get several values from secure storage.
     *
     * @param names List of names to get.
     * @param collection The collection where the values are stored.
     * @return Values for each name.
     */
    private JSONObject get(JSONArray names, String collection) throws GeneralSecurityException, IOException, JSONException {
        Context context = this.cordova.getActivity().getApplicationContext();
        SharedPreferences sharedPreferences = getSharedPreferences(collection);
        JSONObject result = new JSONObject();

        Log.d(TAG, "Get values with names " + names.toString());

        for(int i = 0; i < names.length(); i++) {
            String name = names.optString(i);

            if (name == null || name.isEmpty()) {
                continue;
            }

            String rawValue = sharedPreferences.getString(name, null);
            if (rawValue == null) {
                continue;
            }

            result.put(name, EncryptionHandler.Companion.decrypt(context, rawValue));
        }

        return result;
    }

    /**
     * Store data in secure storage.
     *
     * @param data Data to store, using a name -> value format.
     * @param collection The collection where to store the values.
     */
    private void store(JSONObject data, String collection, boolean durable)
            throws GeneralSecurityException, IOException, JSONException {
        Context context = this.cordova.getActivity().getApplicationContext();
        SharedPreferences sharedPreferences = getSharedPreferences(collection);
        SharedPreferences.Editor editor = sharedPreferences.edit();
        JSONArray names = data.names();

        SharedPreferences encryptionPreferences = null;
        String publicKey = null;
        String privateKey = null;
        if (durable) {
            if (!EncryptionHandler.Companion.encryptionSupported()) {
                throw new GeneralSecurityException("Secure storage encryption is unavailable.");
            }
            publicKey = EncryptionHandler.Companion.getPublicKey(context);
            encryptionPreferences = context.getSharedPreferences(
                PushConstants.COM_ADOBE_PHONEGAP_PUSH,
                Context.MODE_PRIVATE
            );
            privateKey = encryptionPreferences.getString(PUSH_PRIVATE_KEY_PREF, null);

            if (publicKey == null || privateKey == null) {
                throw new IOException("Secure storage encryption key is absent.");
            }
        }

        Log.d(TAG, "Store values with names " + names.toString());

        for(int i = 0; i < names.length(); i++) {
            String name = names.optString(i);

            if (name != null && !name.isEmpty()) {
                String value = data.getString(name);
                String encryptedValue = EncryptionHandler.Companion.encrypt(context, value);
                if (durable && (value.equals(encryptedValue)
                        || !value.equals(EncryptionHandler.Companion.decrypt(context, encryptedValue)))) {
                    throw new IOException("Secure storage encryption key changed during credential preparation.");
                }
                editor.putString(name, encryptedValue);
            }
        }

        if (durable) {
            // Force a real synchronous write of the preferences containing the lazily generated key pair.
            if (encryptionPreferences == null
                    || !encryptionPreferences.edit().putString(IFRN_DURABILITY_MARKER, UUID.randomUUID().toString()).commit()
                    || !publicKey.equals(encryptionPreferences.getString(PUSH_PUBLIC_KEY_PREF, null))
                    || !privateKey.equals(encryptionPreferences.getString(PUSH_PRIVATE_KEY_PREF, null))) {
                throw new IOException("Secure storage encryption key changed before credential publication.");
            }
            if (!editor.commit()) {
                throw new IOException("Secure storage could not confirm the credential write.");
            }
        } else {
            editor.apply();
        }
    }

    /**
     * Delete some values from secure storage.
     *
     * @param names Names to delete.
     * @param collection The collection where to delete the values.
     */
    private void delete(JSONArray names, String collection) throws GeneralSecurityException, IOException {
        Log.d(TAG, "Delete value with names " + names.toString());

        SharedPreferences sharedPreferences = getSharedPreferences(collection);
        SharedPreferences.Editor editor = sharedPreferences.edit();

        for(int i = 0; i < names.length(); i++) {
            String name = names.optString(i);

            if (name != null && !name.isEmpty()) {
                editor.remove(name);
            }
        }

        editor.apply();
    }

    /**
     * Delete all values from a collection.
     *
     * @param collection The collection to delete.
     */
    private void deleteCollection(String collection) throws GeneralSecurityException, IOException {
        Log.d(TAG, "Delete all values in collection " + collection);

        SharedPreferences sharedPreferences = getSharedPreferences(collection);
        SharedPreferences.Editor editor = sharedPreferences.edit();
        editor.clear();
        editor.apply();
    }

    /**
     * Get shared preferences instance.
     *
     * @param collection The collection to use.
     * @return Shared preferences instance.
     */
    private static boolean isIfrnVersion(String collection) {
        return collection.matches("ifrn-session-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}");
    }

    private SharedPreferences getSharedPreferences(String collection) {
        return this.cordova.getActivity().getApplicationContext().getSharedPreferences(
            SHARED_PREFS_NAME + "_" + collection,
            Context.MODE_PRIVATE
        );
    }

}
