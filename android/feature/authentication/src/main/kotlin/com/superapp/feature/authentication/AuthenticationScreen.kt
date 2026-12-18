package com.superapp.feature.authentication

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.network.LoginEmailRequestDto
import com.superapp.core.network.LoginPhoneRequestDto
import com.superapp.core.network.PasswordResetRequestDto
import com.superapp.core.network.RegisterRequestDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.extractApiErrorMessage
import com.superapp.core.security.EncryptedSessionStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AuthUiState(
    val isLoading: Boolean = false,
    val error: String? = null,
    val infoMessage: String? = null,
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
        val cleanName = displayName.trim()
        val cleanEmail = email.trim().ifBlank { null }
        val cleanPhone = phone.trim().ifBlank { null }

        if (cleanName.length < 2) {
            _uiState.value = AuthUiState(error = "Display name must be at least 2 characters")
            return
        }
        if (cleanEmail == null && cleanPhone == null) {
            _uiState.value = AuthUiState(error = "Enter an email address or mobile number (+91...)")
            return
        }
        if (cleanPhone != null && !Regex("^\\+?[1-9]\\d{6,14}$").matches(cleanPhone)) {
            _uiState.value = AuthUiState(error = "Mobile number must be in E.164 format (e.g. +919876543210)")
            return
        }
        if (password.length < 8) {
            _uiState.value = AuthUiState(error = "Password must be at least 8 characters")
            return
        }

        viewModelScope.launch {
            _uiState.value = AuthUiState(isLoading = true)
            try {
                val resp = api.register(
                    RegisterRequestDto(
                        displayName = cleanName,
                        email = cleanEmail,
                        phone = cleanPhone,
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
                _uiState.value = AuthUiState(error = extractApiErrorMessage(t, "Network error"))
            }
        }
    }

    fun login(usePhone: Boolean, identifier: String, password: String, onSuccess: () -> Unit) {
        val cleanId = identifier.trim()
        if (cleanId.isBlank()) {
            _uiState.value = AuthUiState(error = if (usePhone) "Enter your mobile number" else "Enter your email")
            return
        }
        if (password.isBlank()) {
            _uiState.value = AuthUiState(error = "Enter your password")
            return
        }

        viewModelScope.launch {
            _uiState.value = AuthUiState(isLoading = true)
            try {
                val deviceId = sessionStore.getOrCreateDeviceId()
                val resp = if (usePhone) {
                    api.loginPhone(LoginPhoneRequestDto(cleanId, password, deviceId))
                } else {
                    api.loginEmail(LoginEmailRequestDto(cleanId, password, deviceId))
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
                _uiState.value = AuthUiState(error = extractApiErrorMessage(t, "Network error"))
            }
        }
    }

    fun resetPassword(usePhone: Boolean, identifier: String, recoveryCode: String, newPassword: String) {
        val cleanId = identifier.trim()
        val cleanCode = recoveryCode.trim()
        if (cleanId.isBlank() || cleanCode.length < 8 || newPassword.length < 8) {
            _uiState.value = AuthUiState(error = "Enter identifier, valid recovery code, and 8+ char new password")
            return
        }

        viewModelScope.launch {
            _uiState.value = AuthUiState(isLoading = true)
            try {
                val resp = api.resetPassword(
                    PasswordResetRequestDto(
                        identifier = cleanId,
                        identifierType = if (usePhone) "phone" else "email",
                        recoveryCode = cleanCode,
                        newPassword = newPassword
                    )
                )
                if (resp.success) {
                    _uiState.value = AuthUiState(infoMessage = "Password reset successful. Sign in now.")
                } else {
                    _uiState.value = AuthUiState(error = resp.error?.message ?: "Reset failed")
                }
            } catch (t: Throwable) {
                _uiState.value = AuthUiState(error = extractApiErrorMessage(t, "Network error"))
            }
        }
    }

    fun clearMessages() {
        _uiState.value = _uiState.value.copy(error = null, infoMessage = null)
    }
}

@Composable
fun AuthenticationScreen(
    onAuthenticated: () -> Unit,
    viewModel: AuthViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsState()
    var isRegisterMode by remember { mutableStateOf(false) }
    var isResetMode by remember { mutableStateOf(false) }
    var usePhone by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var recoveryCode by remember { mutableStateOf("") }

    val textFieldColors = OutlinedTextFieldDefaults.colors(
        focusedTextColor = Color.Black,
        unfocusedTextColor = Color.Black,
        disabledTextColor = Color.Black,
        focusedLabelColor = Color.Black,
        unfocusedLabelColor = Color.Black,
        focusedPlaceholderColor = Color(0xFF4B5563),
        unfocusedPlaceholderColor = Color(0xFF4B5563),
        focusedBorderColor = Color(0xFF005AC1),
        unfocusedBorderColor = Color(0xFF64748B),
        focusedContainerColor = Color.White,
        unfocusedContainerColor = Color.White,
        cursorColor = Color.Black
    )

    val chipColors = FilterChipDefaults.filterChipColors(
        containerColor = Color(0xFFF1F5F9),
        labelColor = Color.Black,
        selectedContainerColor = Color(0xFFD8E2FF),
        selectedLabelColor = Color.Black
    )

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = Color(0xFFF5F7FB),
        contentColor = Color.Black
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(horizontal = 20.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = "Super App",
                style = MaterialTheme.typography.headlineLarge,
                fontWeight = FontWeight.Bold,
                color = Color.Black,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = when {
                    isResetMode -> "Reset Password with Recovery Code"
                    isRegisterMode -> "Create Super App Account"
                    else -> "Sign in to your account"
                },
                style = MaterialTheme.typography.titleMedium,
                color = Color.Black,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(16.dp))

            if (state.recoveryCodes != null) {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White, contentColor = Color.Black),
                    border = BorderStroke(1.dp, Color(0xFFCBD5E1))
                ) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Text(
                            "Save Your Recovery Codes",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color.Black
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            "Keep these single-use codes safe. You will need one if you forget your password.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.Black
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        state.recoveryCodes!!.forEach { code ->
                            Text(
                                text = code,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.SemiBold,
                                color = Color.Black,
                                modifier = Modifier.padding(vertical = 2.dp)
                            )
                        }
                        Spacer(modifier = Modifier.height(16.dp))
                        Button(
                            onClick = onAuthenticated,
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color(0xFF005AC1),
                                contentColor = Color.White
                            )
                        ) {
                            Text("I Saved These Codes — Continue", color = Color.White)
                        }
                    }
                }
                return@Column
            }

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White, contentColor = Color.Black),
                border = BorderStroke(1.dp, Color(0xFFCBD5E1))
            ) {
                Column(modifier = Modifier.padding(18.dp)) {
                    if (!isResetMode) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            FilterChip(
                                selected = !isRegisterMode,
                                onClick = {
                                    isRegisterMode = false
                                    viewModel.clearMessages()
                                },
                                label = { Text("Sign In", color = Color.Black) },
                                colors = chipColors,
                                modifier = Modifier.weight(1f)
                            )
                            FilterChip(
                                selected = isRegisterMode,
                                onClick = {
                                    isRegisterMode = true
                                    viewModel.clearMessages()
                                },
                                label = { Text("Create Account", color = Color.Black) },
                                colors = chipColors,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        Spacer(modifier = Modifier.height(12.dp))
                    }

                    if (isRegisterMode && !isResetMode) {
                        OutlinedTextField(
                            value = displayName,
                            onValueChange = { displayName = it },
                            label = { Text("Display Name", color = Color.Black) },
                            placeholder = { Text("Your name", color = Color(0xFF4B5563)) },
                            singleLine = true,
                            colors = textFieldColors,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email (optional if mobile entered)", color = Color.Black) },
                            placeholder = { Text("you@example.com", color = Color(0xFF4B5563)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                            colors = textFieldColors,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        OutlinedTextField(
                            value = phone,
                            onValueChange = { phone = it },
                            label = { Text("Mobile Number (optional if email entered)", color = Color.Black) },
                            placeholder = { Text("+919876543210", color = Color(0xFF4B5563)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                            colors = textFieldColors,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = !usePhone,
                                onClick = { usePhone = false },
                                label = { Text("Email", color = Color.Black) },
                                colors = chipColors
                            )
                            FilterChip(
                                selected = usePhone,
                                onClick = { usePhone = true },
                                label = { Text("Mobile", color = Color.Black) },
                                colors = chipColors
                            )
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedTextField(
                            value = if (usePhone) phone else email,
                            onValueChange = { if (usePhone) phone = it else email = it },
                            label = { Text(if (usePhone) "Mobile (+E.164)" else "Email", color = Color.Black) },
                            placeholder = {
                                Text(
                                    if (usePhone) "+919876543210" else "you@example.com",
                                    color = Color(0xFF4B5563)
                                )
                            },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = if (usePhone) KeyboardType.Phone else KeyboardType.Email
                            ),
                            colors = textFieldColors,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    if (isResetMode) {
                        Spacer(modifier = Modifier.height(10.dp))
                        OutlinedTextField(
                            value = recoveryCode,
                            onValueChange = { recoveryCode = it },
                            label = { Text("Recovery Code (XXXX-XXXX-XXXX)", color = Color.Black) },
                            singleLine = true,
                            colors = textFieldColors,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    Spacer(modifier = Modifier.height(10.dp))
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = {
                            Text(
                                if (isResetMode) "New Password (8+ chars)" else "Password (8+ chars)",
                                color = Color.Black
                            )
                        },
                        singleLine = true,
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            TextButton(onClick = { showPassword = !showPassword }) {
                                Text(if (showPassword) "Hide" else "Show", color = Color.Black)
                            }
                        },
                        colors = textFieldColors,
                        modifier = Modifier.fillMaxWidth()
                    )

                    state.error?.let {
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            color = Color(0xFFFEE2E2),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = it,
                                color = Color(0xFF991B1B),
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    state.infoMessage?.let {
                        Spacer(modifier = Modifier.height(10.dp))
                        Surface(
                            color = Color(0xFFDCFCE7),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = it,
                                color = Color(0xFF14532D),
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(16.dp))
                    Button(
                        onClick = {
                            when {
                                isResetMode -> viewModel.resetPassword(
                                    usePhone,
                                    if (usePhone) phone else email,
                                    recoveryCode,
                                    password
                                )
                                isRegisterMode -> viewModel.register(
                                    displayName,
                                    email,
                                    phone,
                                    password,
                                    onAuthenticated
                                )
                                else -> viewModel.login(
                                    usePhone,
                                    if (usePhone) phone else email,
                                    password,
                                    onAuthenticated
                                )
                            }
                        },
                        enabled = !state.isLoading,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF005AC1),
                            contentColor = Color.White,
                            disabledContainerColor = Color(0xFF94A3B8),
                            disabledContentColor = Color.White
                        ),
                        modifier = Modifier.fillMaxWidth().height(50.dp)
                    ) {
                        Text(
                            text = when {
                                state.isLoading -> "Please wait..."
                                isResetMode -> "Reset Password"
                                isRegisterMode -> "Create Account"
                                else -> "Sign In"
                            },
                            color = Color.White,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        TextButton(onClick = {
                            isResetMode = false
                            isRegisterMode = !isRegisterMode
                            viewModel.clearMessages()
                        }) {
                            Text(
                                if (isRegisterMode) "Already have an account? Sign In" else "New here? Register",
                                color = Color.Black
                            )
                        }
                        TextButton(onClick = {
                            isResetMode = !isResetMode
                            viewModel.clearMessages()
                        }) {
                            Text(
                                if (isResetMode) "Back to Sign In" else "Forgot Password?",
                                color = Color.Black
                            )
                        }
                    }
                }
            }
        }
    }
}
