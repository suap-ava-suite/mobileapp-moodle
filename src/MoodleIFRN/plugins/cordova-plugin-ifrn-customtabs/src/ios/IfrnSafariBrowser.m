#import <Cordova/CDVPlugin.h>
#import <AuthenticationServices/AuthenticationServices.h>
#import <UIKit/UIKit.h>

@interface IfrnSafariBrowser : CDVPlugin <ASWebAuthenticationPresentationContextProviding>

@property(nonatomic, strong) ASWebAuthenticationSession *browser;
@property(nonatomic, copy) NSString *openCallbackId;

@end

@implementation IfrnSafariBrowser

- (void)open:(CDVInvokedUrlCommand *)command {
    id candidate = command.arguments.firstObject;
    if (![candidate isKindOfClass:[NSString class]]) {
        [self sendError:@"Destino de autenticação inválido." callbackId:command.callbackId];
        return;
    }

    NSString *rawURL = (NSString *) candidate;
    NSURL *url = [self validatedURL:rawURL];
    if (url == nil) {
        [self sendError:@"Destino de autenticação inválido." callbackId:command.callbackId];
        return;
    }

    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.browser != nil || self.viewController.presentedViewController != nil) {
            [self sendError:@"Já existe uma janela de autenticação aberta." callbackId:command.callbackId];
            return;
        }

        NSString *sessionCallbackId = [command.callbackId copy];
        __weak typeof(self) weakSelf = self;
        ASWebAuthenticationSession *session = [[ASWebAuthenticationSession alloc]
            initWithURL:url
            callbackURLScheme:nil
            completionHandler:^(__unused NSURL *callbackURL, __unused NSError *error) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    __strong typeof(weakSelf) strongSelf = weakSelf;
                    if (strongSelf == nil || ![strongSelf.openCallbackId isEqualToString:sessionCallbackId]) {
                        return;
                    }

                    NSString *callbackId = strongSelf.openCallbackId;
                    strongSelf.openCallbackId = nil;
                    strongSelf.browser = nil;
                    if (callbackId != nil) {
                        CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
                            messageAsString:@"browser-returned"];
                        [strongSelf.commandDelegate sendPluginResult:result callbackId:callbackId];
                    }
                });
            }];
        session.presentationContextProvider = self;
        session.prefersEphemeralWebBrowserSession = NO;
        self.browser = session;
        self.openCallbackId = command.callbackId;

        if (![session start]) {
            self.browser = nil;
            self.openCallbackId = nil;
            [self sendError:@"Não foi possível abrir a autenticação segura." callbackId:command.callbackId];
            return;
        }

        CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK
            messageAsString:@"safari-view-controller"];
        [result setKeepCallbackAsBool:YES];
        [self.commandDelegate sendPluginResult:result callbackId:command.callbackId];
    });
}

- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(__unused ASWebAuthenticationSession *)session {
    return self.viewController.view.window;
}

- (NSURL *)validatedURL:(NSString *)rawURL {
    if (rawURL.length == 0 || rawURL.length > 8192
            || ![rawURL isEqualToString:[rawURL stringByTrimmingCharactersInSet:
                [NSCharacterSet whitespaceAndNewlineCharacterSet]]]
            || [rawURL rangeOfCharacterFromSet:[NSCharacterSet controlCharacterSet]].location != NSNotFound) {
        return nil;
    }

    NSURLComponents *components = [NSURLComponents componentsWithString:rawURL];
    NSNumber *port = components.port;
    if (components == nil
            || ![components.scheme.lowercaseString isEqualToString:@"https"]
            || ![components.host.lowercaseString isEqualToString:@"sso.acesso.gov.br"]
            || components.user != nil
            || components.password != nil
            || (port != nil && port.integerValue != 443)) {
        return nil;
    }

    return [NSURL URLWithString:rawURL];
}

- (void)onReset {
    self.openCallbackId = nil;
    [self.browser cancel];
    self.browser = nil;
}

- (void)sendError:(NSString *)message callbackId:(NSString *)callbackId {
    CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_ERROR messageAsString:message];
    [self.commandDelegate sendPluginResult:result callbackId:callbackId];
}

@end
