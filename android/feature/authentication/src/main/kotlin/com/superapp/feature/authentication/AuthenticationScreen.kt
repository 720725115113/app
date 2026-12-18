package com.superapp.feature.authentication

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.network.LoginEmailRequestDto
import com.superapp.core.network.LoginPhoneRequestDto
import com.superapp.core.network.RegisterRequestDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.security.EncryptedSessionStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AuthUiState(
    val isLoading: Boolean = false,
    val error: String? = null,
    val recoveryCodes: List<String>? = null
)

@HiltViewModel
class AuthViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore
) : ViewModel() {
    private val _uiState = MutableStateFlow(AuthUiState())
    val uiState: StateFlow<AuthUiState> = _uiState

    fun register(displayName: String, email: String, phone: String, password: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState(isLoading = true)
            try {
                val resp = api.register(
                    RegisterRequestDto(
                        displayName = displayName.trim(),
                        email = email.trim().ifBlank { null },
                        phone = phone.trim().ifBlank { null },
                        password = password,
                        deviceId = sessionStore.getOrCreateDeviceId()
                    )
                )
                val auth = resp.data
                if (resp.success && auth != null) {
                    sessionStore.saveSession(
                        auth.tokens.accessToken,
                        auth.tokens.refreshToken,
                        auth.user.userId,
                        auth.sessionId
                    )
                    _uiState.value = AuthUiState(recoveryCodes = auth.recoveryCodes)
                    if (auth.recoveryCodes.isNullOrEmpty()) onSuccess()
                } else {
                    _uiState.value = AuthUiState(error = resp.error?.message ?: "Registration failed")
                }
            } catch (t: Throwable) {
                _uiState.value = AuthUiState(error = t.message ?: "Network error")
            }
        }
    }

    fun login(usePhone: Boolean, identifier: String, password: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _uiState.value = AuthUiState(isLoading = true)
            try {
                val deviceId = sessionStore.getOrCreateDeviceId()
                val resp = if (usePhone) {
                    api.loginPhone(LoginPhoneRequestDto(identifier.trim(), password, deviceId))
                } else {
                    api.loginEmail(LoginEmailRequestDto(identifier.trim(), password, deviceId))
                }
                val auth = resp.data
                if (resp.success && auth != null) {
                    sessionStore.saveSession(
                        auth.tokens.accessToken,
                        auth.tokens.refreshToken,
                        auth.user.userId,
                        auth.sessionId
                    )
                    _uiState.value = AuthUiState()
                    onSuccess()
                } else {
                    _uiState.value = AuthUiState(error = resp.error?.message ?: "Login failed")
                }
            } catch (t: Throwable) {
                _uiState.value = AuthUiState(error = t.message ?: "Network error")
            }
        }
    }
}

@Composable
fun AuthenticationScreen(
    onAuthenticated: () -> Unit,
    viewModel: AuthViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsState()
    var isRegisterMode by remember { mutableStateOf(false) }
    var usePhone by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = if (isRegisterMode) "Create Super App Account" else "Sign In",
            style = MaterialTheme.typography.headlineMedium
        )
        Spacer(modifier = Modifier.height(16.dp))

        if (state.recoveryCodes != null) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Save Your Recovery Codes", style = MaterialTheme.typography.titleMedium)
                    Spacer(modifier = Modifier.height(8.dp))
                    state.recoveryCodes!!.forEach { code -> Text(code) }
                    Spacer(modifier = Modifier.height(12.dp))
                    Button(onClick = onAuthenticated, modifier = Modifier.fillMaxWidth()) {
                        Text("I Saved These Codes — Continue")
                    }
                }
            }
            return@Column
        }

        if (isRegisterMode) {
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it },
                label = { Text("Display Name") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email (optional if phone set)") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("Mobile E.164 e.g. +919876543210") },
                modifier = Modifier.fillMaxWidth()
            )
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = !usePhone, onClick = { usePhone = false }, label = { Text("Email") })
                FilterChip(selected = usePhone, onClick = { usePhone = true }, label = { Text("Mobile") })
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedTextField(
                value = if (usePhone) phone else email,
                onValueChange = { if (usePhone) phone = it else email = it },
                label = { Text(if (usePhone) "Mobile (+E.164)" else "Email") },
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(modifier = Modifier.height(8.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password (8+ chars)") },
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )

        if (state.error != null) {
            Spacer(modifier = Modifier.height(8.dp))
            Text(state.error!!, color = MaterialTheme.colorScheme.error)
        }

        Spacer(modifier = Modifier.height(16.dp))
        Button(
            onClick = {
                if (isRegisterMode) {
                    viewModel.register(displayName, email, phone, password, onAuthenticated)
                } else {
                    viewModel.login(usePhone, if (usePhone) phone else email, password, onAuthenticated)
                }
            },
            enabled = !state.isLoading,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (state.isLoading) "Please wait..." else if (isRegisterMode) "Register" else "Sign In")
        }

        TextButton(onClick = { isRegisterMode = !isRegisterMode }) {
            Text(if (isRegisterMode) "Already have an account? Sign In" else "Need an account? Register")
        }
    }
}
